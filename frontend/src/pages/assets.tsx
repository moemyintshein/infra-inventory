import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive, ArchiveRestore, Clock3, Columns3, Pencil, Plus, Save, Server, Star, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { api, type ListResponse } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatDate, humanize, relativeTime } from "@/lib/utils";
import { DataTable, TableFooter, type Column, type SortState } from "@/components/shared/table";
import { FilterBar, PageHeader, SearchInput, StatusBadge } from "@/components/shared/common";
import { ExportMenu } from "@/components/shared/export-menu";
import { Button, Checkbox, Field, Input } from "@/components/ui/primitives";
import { FilterSelect, NativeSelect } from "@/components/ui/select";
import { ConfirmDialog, Modal } from "@/components/ui/dialog";
import { Popover, PopoverContent, PopoverTrigger, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/overlays";
import { AssetFormModal } from "@/features/assets/asset-form";
import { TagBadge } from "@/features/assets/asset-tags";
import type { AssetRow, CustomFieldDefinition, ReferenceItem, SavedView, Tag } from "@/lib/types";

const BASE_COLUMN_KEYS = ["hostname", "assetType", "assetCode", "environment", "tags", "status", "primaryIp", "ownerName", "lastDiscoveredAt", "updatedAt"];
const COLUMN_STORAGE_KEY = "infravault.assets.columns";

function initialColumns(): string[] {
  try {
    const stored = JSON.parse(localStorage.getItem(COLUMN_STORAGE_KEY) ?? "null");
    if (Array.isArray(stored) && stored.every((key) => typeof key === "string")) return stored;
  } catch {
    // Ignore malformed local state.
  }
  return BASE_COLUMN_KEYS;
}
import { MoreHorizontal } from "lucide-react";

interface AssetsPageProps {
  category?: "physical_server" | "virtual_machine";
}

export function AssetsPage({ category }: AssetsPageProps) {
  const { hasPermission } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();

  const [q, setQ] = useState(searchParams.get("q") ?? "");
  const [environmentId, setEnvironmentId] = useState("all");
  const [locationId, setLocationId] = useState("all");
  const [assetTypeId, setAssetTypeId] = useState("all");
  const [status, setStatus] = useState("all");
  const [archived, setArchived] = useState<"false" | "true" | "all">("false");
  const [staleOnly, setStaleOnly] = useState(searchParams.get("stale") === "1");
  const [tagId, setTagId] = useState("all");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [sort, setSort] = useState<SortState | null>({ field: "updatedAt", direction: "desc" });
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<AssetRow | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AssetRow | null>(null);
  const [bulkAction, setBulkAction] = useState<"archive" | "restore" | "delete" | null>(null);
  const [visibleColumns, setVisibleColumns] = useState<string[]>(initialColumns);
  const [selectedViewId, setSelectedViewId] = useState("all");
  const [saveViewOpen, setSaveViewOpen] = useState(false);
  const [viewName, setViewName] = useState("");
  const [viewShared, setViewShared] = useState(false);
  const [viewDefault, setViewDefault] = useState(false);
  const [bulkEditOpen, setBulkEditOpen] = useState(false);
  const [bulkForm, setBulkForm] = useState<{ action: string; value: string; tagIds: string[] }>({ action: "setStatus", value: "active", tagIds: [] });

  const environments = useQuery({
    queryKey: ["reference", "environments"],
    queryFn: () => api.get<{ data: ReferenceItem[] }>("/reference/environments"),
    staleTime: 5 * 60_000,
  });
  const locations = useQuery({
    queryKey: ["reference", "locations"],
    queryFn: () => api.get<{ data: ReferenceItem[] }>("/reference/locations"),
    staleTime: 5 * 60_000,
  });
  const assetTypes = useQuery({
    queryKey: ["reference", "asset-types"],
    queryFn: () => api.get<{ data: ReferenceItem[] }>("/reference/asset-types"),
    staleTime: 5 * 60_000,
  });
  const effectiveSettings = useQuery({
    queryKey: ["settings", "effective"],
    queryFn: () => api.get<{ data: { staleDays: number } }>("/settings/effective"),
    staleTime: 5 * 60_000,
  });
  const staleDays = effectiveSettings.data?.data.staleDays;
  const tags = useQuery({
    queryKey: ["tags"],
    queryFn: () => api.get<{ data: Tag[] }>("/tags"),
    staleTime: 60_000,
  });
  const customFieldDefinitions = useQuery({
    queryKey: ["custom-fields", "list-columns"],
    queryFn: () => api.get<{ data: CustomFieldDefinition[] }>("/custom-fields"),
    staleTime: 5 * 60_000,
  });
  const savedViews = useQuery({
    queryKey: ["saved-views", "assets"],
    queryFn: () => api.get<{ data: SavedView[] }>("/saved-views", { scope: "assets" }),
  });
  const showInListDefinitions = (customFieldDefinitions.data?.data ?? []).filter((definition) => definition.showInList);

  const filters = useMemo(
    () => ({
      page,
      pageSize,
      sort: sort ? `${sort.field}:${sort.direction}` : undefined,
      q: q || undefined,
      category,
      assetTypeId: assetTypeId === "all" ? undefined : assetTypeId,
      environmentId: environmentId === "all" ? undefined : environmentId,
      locationId: locationId === "all" ? undefined : locationId,
      status: status === "all" ? undefined : status,
      archived,
      staleDays: staleOnly ? staleDays : undefined,
      tags: tagId === "all" ? undefined : tagId,
    }),
    [page, pageSize, sort, q, category, assetTypeId, environmentId, locationId, status, archived, staleOnly, staleDays, tagId],
  );

  const assets = useQuery({
    queryKey: ["assets", filters],
    queryFn: () => api.get<ListResponse<AssetRow>>("/assets", filters),
  });

  useEffect(() => {
    if (searchParams.get("new") === "1" && hasPermission("asset:write")) {
      setEditing(null);
      setFormOpen(true);
      searchParams.delete("new");
      setSearchParams(searchParams, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  const invalidate = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["assets"] }),
      queryClient.invalidateQueries({ queryKey: ["dashboard"] }),
    ]);
    setSelected(new Set());
  };

  const bulkMutation = useMutation({
    mutationFn: (action: "archive" | "restore" | "delete") =>
      api.post<{ data: { affected: number } }>("/assets/bulk", { ids: [...selected], action }),
    onSuccess: async (response) => {
      toast.success(`${response.data.affected} asset(s) updated`);
      setBulkAction(null);
      await invalidate();
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const deleteMutation = useMutation({
    mutationFn: (asset: AssetRow) => api.delete(`/assets/${asset.id}`),
    onSuccess: async () => {
      toast.success("Asset deleted");
      setDeleteTarget(null);
      await invalidate();
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const bulkEditMutation = useMutation({
    mutationFn: () => {
      const payload: Record<string, unknown> = { ids: [...selected], action: bulkForm.action };
      if (bulkForm.action === "addTags" || bulkForm.action === "removeTags") payload.tagIds = bulkForm.tagIds;
      else if (bulkForm.action !== "clearOwner") payload.value = bulkForm.value;
      return api.post<{ data: { affected: number } }>("/assets/bulk", payload);
    },
    onSuccess: async (response) => {
      toast.success(`${response.data.affected} asset(s) updated`);
      setBulkEditOpen(false);
      await invalidate();
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const saveView = useMutation({
    mutationFn: () =>
      api.post("/saved-views", {
        name: viewName.trim(),
        scope: "assets",
        filters: {
          q,
          assetTypeId: assetTypeId === "all" ? undefined : assetTypeId,
          environmentId: environmentId === "all" ? undefined : environmentId,
          locationId: locationId === "all" ? undefined : locationId,
          status: status === "all" ? undefined : status,
          archived,
          tagId: tagId === "all" ? undefined : tagId,
        },
        sort: sort ? `${sort.field}:${sort.direction}` : null,
        columns: visibleColumns,
        isShared: viewShared,
        isDefault: viewDefault,
      }),
    onSuccess: async () => {
      toast.success("View saved");
      setSaveViewOpen(false);
      setViewName("");
      setViewShared(false);
      setViewDefault(false);
      await queryClient.invalidateQueries({ queryKey: ["saved-views", "assets"] });
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const deleteView = useMutation({
    mutationFn: (id: string) => api.delete(`/saved-views/${id}`),
    onSuccess: async () => {
      toast.success("View deleted");
      setSelectedViewId("all");
      await queryClient.invalidateQueries({ queryKey: ["saved-views", "assets"] });
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const makeViewDefault = useMutation({
    mutationFn: (id: string) => api.patch(`/saved-views/${id}`, { isDefault: true }),
    onSuccess: async () => {
      toast.success("Default view updated");
      await queryClient.invalidateQueries({ queryKey: ["saved-views", "assets"] });
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const applyView = (viewId: string) => {
    setSelectedViewId(viewId);
    if (viewId === "all") return;
    const view = (savedViews.data?.data ?? []).find((candidate) => candidate.id === viewId);
    if (!view) return;
    const values = view.filters ?? {};
    const text = (key: string, fallback: string) => (typeof values[key] === "string" ? (values[key] as string) : fallback);
    setQ(text("q", ""));
    setAssetTypeId(text("assetTypeId", "all"));
    setEnvironmentId(text("environmentId", "all"));
    setLocationId(text("locationId", "all"));
    setStatus(text("status", "all"));
    setTagId(text("tagId", "all"));
    setArchived(values.archived === "true" || values.archived === "all" ? values.archived : "false");
    if (view.sort) {
      const [field, direction] = view.sort.split(":");
      if (field && (direction === "asc" || direction === "desc")) setSort({ field, direction });
    }
    if (view.columns?.length) setVisibleColumns(view.columns);
    setStaleOnly(false);
    setPage(1);
  };

  const defaultViewApplied = useRef(false);
  useEffect(() => {
    if (defaultViewApplied.current || !savedViews.data) return;
    defaultViewApplied.current = true;
    const defaultView = savedViews.data.data.find((view) => view.isDefault);
    if (defaultView && !searchParams.toString()) applyView(defaultView.id);
    // Apply the default view once per mount; later filter changes are user-driven.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [savedViews.data]);

  useEffect(() => {
    localStorage.setItem(COLUMN_STORAGE_KEY, JSON.stringify(visibleColumns));
  }, [visibleColumns]);

  const title = category === "physical_server" ? "Physical Servers" : category === "virtual_machine" ? "Virtual Machines" : "Assets";
  const breadcrumbs = [{ label: "Infrastructure", href: "/infrastructure" }, { label: title }];
  const rows = assets.data?.data ?? [];
  const meta = assets.data?.meta;

  const toggleArchived = async (asset: AssetRow) => {
    try {
      await api.post(`/assets/${asset.id}/${asset.status === "archived" ? "restore" : "archive"}`, {});
      toast.success(asset.status === "archived" ? "Asset restored" : "Asset archived");
      await invalidate();
    } catch (error) {
      toast.error((error as Error).message);
    }
  };

  const baseColumns: Array<Column<AssetRow>> = [
    {
      key: "hostname",
      header: "Hostname",
      sortable: true,
      render: (asset) => (
        <div className="min-w-0">
          <Link to={`/assets/${asset.id}`} className="block truncate font-medium text-slate-900 hover:text-brand-600 hover:underline">
            {asset.hostname}
          </Link>
          <p className="truncate text-[11px] text-slate-400">
            {asset.displayName ?? asset.assetType?.name ?? "—"}
            {asset.assetTag ? ` · ${asset.assetTag}` : ""}
          </p>
        </div>
      ),
    },
    {
      key: "assetType",
      header: "Type",
      render: (asset) => <span className="text-xs text-slate-600">{asset.assetType?.name ?? "—"}</span>,
    },
    {
      key: "assetCode",
      header: "Code / Category",
      sortable: true,
      render: (asset) => (
        <div className="min-w-0">
          {asset.assetCode ? (
            <span className="font-mono text-xs font-medium text-slate-800">{asset.assetCode}</span>
          ) : (
            <span className="text-xs text-slate-400">—</span>
          )}
          {asset.assetCategory ? <p className="truncate text-[11px] text-slate-500">{asset.assetCategory}</p> : null}
        </div>
      ),
    },
    {
      key: "environment",
      header: "Environment",
      render: (asset) =>
        asset.environment ? (
          <span className="inline-flex items-center gap-1.5 text-xs text-slate-600">
            <span className="h-2 w-2 rounded-full" style={{ backgroundColor: asset.environment.color ?? "#94a3b8" }} />
            {asset.environment.name}
          </span>
        ) : (
          <span className="text-xs text-slate-400">Unassigned</span>
        ),
    },
    {
      key: "tags",
      header: "Tags",
      render: (asset) => {
        const assetTags = (asset.tags as Tag[] | undefined) ?? [];
        if (assetTags.length === 0) return <span className="text-xs text-slate-400">—</span>;
        return (
          <div className="flex max-w-[180px] flex-wrap gap-1">
            {assetTags.slice(0, 2).map((tag) => <TagBadge key={tag.id} tag={tag} />)}
            {assetTags.length > 2 ? <span className="text-[10px] text-slate-400">+{assetTags.length - 2}</span> : null}
          </div>
        );
      },
    },
    {
      key: "status",
      header: "Status",
      sortable: true,
      render: (asset) => <StatusBadge status={asset.status} />,
    },
    {
      key: "primaryIp",
      header: "Primary IP",
      render: (asset) => <span className="font-mono text-xs text-slate-600">{asset.primaryIp ?? "—"}</span>,
    },
    {
      key: "ownerName",
      header: "Owner",
      render: (asset) => (
        <span className="text-xs text-slate-600">{asset.ownerName ?? <span className="text-slate-400">Unassigned</span>}</span>
      ),
    },
    {
      key: "lastDiscoveredAt",
      header: "Last discovered",
      sortable: true,
      render: (asset) => <span className="text-xs text-slate-500">{asset.lastDiscoveredAt ? relativeTime(asset.lastDiscoveredAt) : "—"}</span>,
    },
    {
      key: "updatedAt",
      header: "Updated",
      sortable: true,
      render: (asset) => <span className="text-xs text-slate-500">{formatDate(asset.updatedAt)}</span>,
    },
    {
      key: "actions",
      header: "",
      align: "right",
      render: (asset) => (
        <div onClick={(event) => event.stopPropagation()}>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" onClick={(event) => event.stopPropagation()} aria-label="Asset actions">
                <MoreHorizontal className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuLabel>Actions</DropdownMenuLabel>
              <DropdownMenuItem onSelect={() => navigate(`/assets/${asset.id}`)}>View details</DropdownMenuItem>
              {hasPermission("asset:write") ? (
                <DropdownMenuItem
                  onSelect={() => {
                    setEditing(asset);
                    setFormOpen(true);
                  }}
                >
                  <Pencil className="h-3.5 w-3.5" /> Edit asset
                </DropdownMenuItem>
              ) : null}
              {hasPermission("asset:write") ? (
                <DropdownMenuItem onSelect={() => void toggleArchived(asset)}>
                  {asset.status === "archived" ? <ArchiveRestore className="h-3.5 w-3.5" /> : <Archive className="h-3.5 w-3.5" />}
                  {asset.status === "archived" ? "Restore" : "Archive"}
                </DropdownMenuItem>
              ) : null}
              {hasPermission("asset:delete") ? (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem destructive onSelect={() => setDeleteTarget(asset)}>
                    <Trash2 className="h-3.5 w-3.5" /> Delete asset
                  </DropdownMenuItem>
                </>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      ),
    },
  ];

  const customFieldColumns: Array<Column<AssetRow>> = showInListDefinitions.map((definition) => ({
    key: `cf:${definition.id}`,
    header: definition.label,
    render: (asset) => {
      const entry = ((asset.customFields as Array<{ definitionId: string; value: unknown }> | undefined) ?? []).find(
        (candidate) => candidate.definitionId === definition.id,
      );
      const value = entry?.value;
      if (value === null || value === undefined || value === "" || (Array.isArray(value) && value.length === 0)) {
        return <span className="text-xs text-slate-400">—</span>;
      }
      if (Array.isArray(value)) return <span className="text-xs text-slate-600">{value.join(", ")}</span>;
      if (typeof value === "boolean") return <span className="text-xs text-slate-600">{value ? "Yes" : "No"}</span>;
      return <span className="text-xs text-slate-600">{String(value)}</span>;
    },
  }));

  const allColumns = [...baseColumns, ...customFieldColumns];
  const columns = allColumns.filter(
    (column) => column.key === "actions" || column.key === "hostname" || visibleColumns.includes(column.key),
  );

  const selectedView = (savedViews.data?.data ?? []).find((view) => view.id === selectedViewId);

  return (
    <div>
      <PageHeader
        title={title}
        description={
          category === "physical_server"
            ? "Physical compute inventory with hardware, placement and ownership detail."
            : category === "virtual_machine"
              ? "Virtual machine inventory, including VMware guest configuration and placement."
              : "Central inventory of every infrastructure asset in the CMDB."
        }
        breadcrumbs={breadcrumbs}
        actions={
          <>
            <ExportMenu path="/export/assets" query={{ ...filters, page: undefined, pageSize: undefined }} />
            {hasPermission("import:run") ? (
              <Button variant="outline" size="sm" onClick={() => navigate("/administration?tab=import")}>
                <Upload className="h-3.5 w-3.5" /> Import
              </Button>
            ) : null}
            {hasPermission("asset:write") ? (
              <Button
                variant="primary"
                size="sm"
                onClick={() => {
                  setEditing(null);
                  setFormOpen(true);
                }}
              >
                <Plus className="h-3.5 w-3.5" /> New asset
              </Button>
            ) : null}
          </>
        }
      />

      <div className="mb-3 flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
        <FilterBar>
          <SearchInput value={q} onChange={(value) => { setQ(value); setPage(1); }} placeholder="Search hostname, code, category, tag, serial, IP, owner…" className="w-full sm:w-72" />
          {!category ? (
            <FilterSelect
              value={assetTypeId}
              onValueChange={(value) => { setAssetTypeId(value); setPage(1); }}
              placeholder="All types"
              options={(assetTypes.data?.data ?? []).map((type) => ({ value: type.id, label: type.name }))}
            />
          ) : null}
          <FilterSelect
            value={environmentId}
            onValueChange={(value) => { setEnvironmentId(value); setPage(1); }}
            placeholder="All environments"
            options={(environments.data?.data ?? []).map((environment) => ({ value: environment.id, label: environment.name }))}
          />
          <FilterSelect
            value={locationId}
            onValueChange={(value) => { setLocationId(value); setPage(1); }}
            placeholder="All locations"
            options={(locations.data?.data ?? []).map((location) => ({ value: location.id, label: location.name }))}
          />
          <FilterSelect
            value={status}
            onValueChange={(value) => { setStatus(value); setPage(1); }}
            placeholder="All statuses"
            options={["active", "inactive", "maintenance", "provisioning", "retired", "archived", "unknown"].map((value) => ({
              value,
              label: humanize(value),
            }))}
          />
          <FilterSelect
            value={archived}
            onValueChange={(value) => { setArchived(value as "false" | "true" | "all"); setPage(1); }}
            placeholder="Active only"
            options={[
              { value: "false", label: "Active only" },
              { value: "true", label: "Archived only" },
              { value: "all", label: "Include archived" },
            ]}
          />
          <FilterSelect
            value={tagId}
            onValueChange={(value) => { setTagId(value); setPage(1); }}
            placeholder="All tags"
            options={(tags.data?.data ?? []).map((tag) => ({ value: tag.id, label: tag.name }))}
          />
          <Button
            variant={staleOnly ? "primary" : "outline"}
            size="sm"
            disabled={!staleDays}
            onClick={() => {
              const next = !staleOnly;
              setStaleOnly(next);
              setPage(1);
              const params = new URLSearchParams(searchParams);
              if (next) params.set("stale", "1");
              else params.delete("stale");
              setSearchParams(params, { replace: true });
            }}
            title={staleDays ? `Discovered assets not seen in ${staleDays} days` : "Loading stale threshold"}
          >
            <Clock3 className="h-3.5 w-3.5" />
            {staleDays ? `Stale >${staleDays}d` : "Stale"}
          </Button>
        </FilterBar>

        <div className="flex flex-wrap items-center gap-1.5">
          <FilterSelect
            value={selectedViewId}
            onValueChange={applyView}
            placeholder="All views"
            options={(savedViews.data?.data ?? []).map((view) => ({
              value: view.id,
              label: `${view.name}${view.isShared ? " (shared)" : ""}${view.isDefault ? " ★" : ""}`,
            }))}
          />
          <Button variant="outline" size="sm" onClick={() => setSaveViewOpen(true)}>
            <Save className="h-3.5 w-3.5" /> Save view
          </Button>
          {selectedView?.isOwner ? (
            <>
              <Button
                variant={selectedView.isDefault ? "primary" : "ghost"}
                size="icon-sm"
                aria-label="Make default view"
                title="Make default view"
                onClick={() => makeViewDefault.mutate(selectedView.id)}
              >
                <Star className="h-3.5 w-3.5" />
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                className="text-red-600 hover:bg-red-50"
                aria-label="Delete view"
                title="Delete view"
                onClick={() => deleteView.mutate(selectedView.id)}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            </>
          ) : null}
          <Popover>
            <PopoverTrigger asChild>
              <Button variant="outline" size="sm">
                <Columns3 className="h-3.5 w-3.5" /> Columns
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-64 p-3">
              <div className="mb-2 flex items-center justify-between">
                <p className="text-xs font-semibold text-slate-700">Visible columns</p>
                <button
                  type="button"
                  className="text-[11px] text-brand-600 hover:underline"
                  onClick={() => setVisibleColumns(BASE_COLUMN_KEYS)}
                >
                  Reset
                </button>
              </div>
              <div className="max-h-72 space-y-1 overflow-y-auto">
                {allColumns.filter((column) => column.key !== "actions").map((column) => (
                  <label key={column.key} className="flex cursor-pointer items-center gap-2 rounded px-1 py-1 text-xs text-slate-700 hover:bg-slate-50">
                    <Checkbox
                      checked={visibleColumns.includes(column.key)}
                      disabled={column.key === "hostname"}
                      onCheckedChange={(checked) =>
                        setVisibleColumns((current) =>
                          checked === true
                            ? [...new Set([...current, column.key])]
                            : current.filter((key) => key !== column.key),
                        )
                      }
                    />
                    {column.header || "Custom field"}
                    {column.key.startsWith("cf:") ? <span className="ml-auto text-[10px] text-slate-400">custom</span> : null}
                  </label>
                ))}
              </div>
            </PopoverContent>
          </Popover>
        </div>
      </div>

      {selected.size > 0 ? (
        <div className="mb-2 flex flex-wrap items-center gap-2 rounded-lg border border-brand-200 bg-brand-50/60 px-3 py-2 text-xs text-slate-700">
          <span className="font-medium">{selected.size} selected</span>
          <Button
            variant="outline"
            size="xs"
            onClick={() => {
              setBulkForm({ action: "setStatus", value: "active", tagIds: [] });
              setBulkEditOpen(true);
            }}
          >
            <Pencil className="h-3 w-3" /> Edit fields
          </Button>
          <Button variant="outline" size="xs" onClick={() => setBulkAction("archive")}>
            <Archive className="h-3 w-3" /> Archive
          </Button>
          <Button variant="outline" size="xs" onClick={() => setBulkAction("restore")}>
            <ArchiveRestore className="h-3 w-3" /> Restore
          </Button>
          {hasPermission("asset:delete") ? (
            <Button variant="outline" size="xs" className="text-red-600" onClick={() => setBulkAction("delete")}>
              <Trash2 className="h-3 w-3" /> Delete
            </Button>
          ) : null}
          <Button variant="ghost" size="xs" className="ml-auto" onClick={() => setSelected(new Set())}>
            Clear selection
          </Button>
        </div>
      ) : null}

      <DataTable
        columns={columns}
        rows={rows}
        getRowId={(asset) => asset.id}
        loading={assets.isLoading}
        error={assets.error as Error | null}
        onRetry={() => void assets.refetch()}
        onRowClick={(asset) => navigate(`/assets/${asset.id}`)}
        emptyTitle={category === "physical_server" ? "No physical servers found" : category === "virtual_machine" ? "No virtual machines found" : "No assets found"}
        emptyDescription="Adjust the filters, import a CSV/XLSX file, or create a new asset."
        emptyIcon={Server}
        emptyAction={
          hasPermission("asset:write") ? (
            <Button variant="primary" size="sm" onClick={() => { setEditing(null); setFormOpen(true); }}>
              <Plus className="h-3.5 w-3.5" /> New asset
            </Button>
          ) : undefined
        }
        selection={{ selected, onChange: setSelected }}
        sort={sort}
        onSortChange={(next) => { setSort(next); setPage(1); }}
        footer={
          meta ? (
            <TableFooter
              page={meta.page}
              pageSize={meta.pageSize}
              total={meta.total}
              totalPages={meta.totalPages}
              onPageChange={setPage}
              onPageSizeChange={(size) => { setPageSize(size); setPage(1); }}
              selectionCount={selected.size}
            />
          ) : null
        }
      />

      <p className="mt-2 flex items-center gap-1 text-[11px] text-slate-400">
        <span className="inline-block h-3 w-3 rounded border border-slate-300" /> Use the row checkboxes for bulk archive, restore or delete.
      </p>

      <AssetFormModal
        open={formOpen}
        onOpenChange={(open) => {
          setFormOpen(open);
          if (!open) setEditing(null);
        }}
        asset={editing}
        defaultCategory={category}
        onSaved={(asset) => {
          if (!editing) navigate(`/assets/${asset.id}`);
        }}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title="Delete this asset?"
        description={
          deleteTarget
            ? `${deleteTarget.hostname} will be soft-deleted and hidden from inventory. The record is retained for audit and can be recovered by an administrator from the database.`
            : ""
        }
        confirmLabel="Delete asset"
        destructive
        loading={deleteMutation.isPending}
        onConfirm={() => deleteTarget && deleteMutation.mutate(deleteTarget)}
      />

      <ConfirmDialog
        open={bulkAction !== null}
        onOpenChange={(open) => !open && setBulkAction(null)}
        title={
          bulkAction === "delete"
            ? `Delete ${selected.size} assets?`
            : bulkAction === "archive"
              ? `Archive ${selected.size} assets?`
              : `Restore ${selected.size} assets?`
        }
        description={
          bulkAction === "delete"
            ? "Soft-deleted assets are hidden from inventory and excluded from reports. This action is recorded in the audit log."
            : bulkAction === "archive"
              ? "Archived assets remain in the database but are excluded from active inventory views."
              : "Restored assets return to active status."
        }
        confirmLabel={bulkAction === "delete" ? "Delete" : bulkAction === "archive" ? "Archive" : "Restore"}
        destructive={bulkAction === "delete"}
        loading={bulkMutation.isPending}
        onConfirm={() => bulkAction && bulkMutation.mutate(bulkAction)}
      />

      <Modal
        open={bulkEditOpen}
        onOpenChange={setBulkEditOpen}
        title={`Edit ${selected.size} selected asset(s)`}
        description="Only the chosen field is changed; every other value is preserved."
        footer={
          <>
            <Button variant="outline" size="sm" onClick={() => setBulkEditOpen(false)}>Cancel</Button>
            <Button size="sm" loading={bulkEditMutation.isPending} onClick={() => bulkEditMutation.mutate()}>Apply changes</Button>
          </>
        }
      >
        <div className="space-y-3">
          <Field label="Field to update">
            <NativeSelect
              value={bulkForm.action}
              onChange={(event) => {
                const action = event.target.value;
                const value =
                  action === "setStatus" ? "active"
                    : action === "setOwner" ? ""
                      : action === "addTags" || action === "removeTags" || action === "clearOwner" ? ""
                        : "all";
                setBulkForm({ action, value, tagIds: [] });
              }}
            >
              <option value="setStatus">Status</option>
              <option value="setEnvironment">Environment</option>
              <option value="setLocation">Location</option>
              <option value="setOwner">Owner</option>
              <option value="clearOwner">Clear owner</option>
              <option value="addTags">Add tags</option>
              <option value="removeTags">Remove tags</option>
            </NativeSelect>
          </Field>

          {bulkForm.action === "setStatus" ? (
            <Field label="Status">
              <NativeSelect value={bulkForm.value} onChange={(event) => setBulkForm({ ...bulkForm, value: event.target.value })}>
                {["active", "inactive", "maintenance", "provisioning", "retired", "archived", "unknown"].map((value) => (
                  <option key={value} value={value}>{humanize(value)}</option>
                ))}
              </NativeSelect>
            </Field>
          ) : null}

          {bulkForm.action === "setEnvironment" ? (
            <Field label="Environment">
              <NativeSelect value={bulkForm.value} onChange={(event) => setBulkForm({ ...bulkForm, value: event.target.value })}>
                <option value="all">Choose an environment…</option>
                {(environments.data?.data ?? []).map((environment) => (
                  <option key={environment.id} value={environment.id}>{environment.name}</option>
                ))}
              </NativeSelect>
            </Field>
          ) : null}

          {bulkForm.action === "setLocation" ? (
            <Field label="Location">
              <NativeSelect value={bulkForm.value} onChange={(event) => setBulkForm({ ...bulkForm, value: event.target.value })}>
                <option value="all">Choose a location…</option>
                {(locations.data?.data ?? []).map((location) => (
                  <option key={location.id} value={location.id}>{location.name}</option>
                ))}
              </NativeSelect>
            </Field>
          ) : null}

          {bulkForm.action === "setOwner" ? (
            <Field label="Owner name" hint="Sets the owner name on every selected asset.">
              <Input value={bulkForm.value} onChange={(event) => setBulkForm({ ...bulkForm, value: event.target.value })} placeholder="Platform Team" />
            </Field>
          ) : null}

          {bulkForm.action === "clearOwner" ? (
            <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-700">
              Owner name, email and phone will be cleared on the selected assets.
            </p>
          ) : null}

          {bulkForm.action === "addTags" || bulkForm.action === "removeTags" ? (
            <Field
              label={bulkForm.action === "addTags" ? "Tags to add" : "Tags to remove"}
              hint="Only the selected tags are changed."
            >
              <div className="grid max-h-56 gap-1 overflow-y-auto rounded-lg border border-slate-200 p-2 sm:grid-cols-2">
                {(tags.data?.data ?? []).map((tag) => (
                  <label key={tag.id} className="flex cursor-pointer items-center gap-2 rounded px-1 py-1 text-xs text-slate-700 hover:bg-slate-50">
                    <Checkbox
                      checked={bulkForm.tagIds.includes(tag.id)}
                      onCheckedChange={(checked) =>
                        setBulkForm((current) => ({
                          ...current,
                          tagIds: checked === true
                            ? [...current.tagIds, tag.id]
                            : current.tagIds.filter((id) => id !== tag.id),
                        }))
                      }
                    />
                    <span className="h-2 w-2 rounded-full" style={{ backgroundColor: tag.color ?? "#94a3b8" }} />
                    {tag.name}
                  </label>
                ))}
                {(tags.data?.data ?? []).length === 0 ? <p className="text-xs text-slate-500">No tags yet.</p> : null}
              </div>
            </Field>
          ) : null}
        </div>
      </Modal>

      <Modal
        open={saveViewOpen}
        onOpenChange={setSaveViewOpen}
        title="Save current view"
        description="Saved views store filters, sorting and visible columns."
        footer={
          <>
            <Button variant="outline" size="sm" onClick={() => setSaveViewOpen(false)}>Cancel</Button>
            <Button size="sm" disabled={!viewName.trim()} loading={saveView.isPending} onClick={() => saveView.mutate()}>
              Save view
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Field label="View name" required>
            <Input value={viewName} maxLength={100} onChange={(event) => setViewName(event.target.value)} placeholder="Production servers" />
          </Field>
          <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-700">
            <Checkbox checked={viewShared} onCheckedChange={(checked) => setViewShared(checked === true)} />
            Share this view with other users
          </label>
          <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-700">
            <Checkbox checked={viewDefault} onCheckedChange={(checked) => setViewDefault(checked === true)} />
            Make this my default asset view
          </label>
        </div>
      </Modal>
    </div>
  );
}
