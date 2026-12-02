import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Database, MoreHorizontal, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { api, type ListResponse } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatBytes, humanize } from "@/lib/utils";
import { formToPayload } from "@/lib/forms";
import { DataTable, TableFooter, type Column } from "@/components/shared/table";
import { FilterBar, PageHeader, ProgressBar, SearchInput, StatusBadge } from "@/components/shared/common";
import { ExportMenu } from "@/components/shared/export-menu";
import { Button, Checkbox, Field, Input, Textarea } from "@/components/ui/primitives";
import { ConfirmDialog, Modal } from "@/components/ui/dialog";
import { FilterSelect, NativeSelect } from "@/components/ui/select";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/overlays";
import type { ReferenceItem } from "@/lib/types";

interface StorageRow {
  id: string;
  name: string;
  vendor: string;
  model: string | null;
  serialNumber: string | null;
  managementIp: string | null;
  firmwareVersion: string | null;
  adapter: string;
  healthStatus: string;
  totalBytes: string;
  usedBytes: string;
  freeBytes: string;
  usagePercent: number;
  physicalTotalBytes: string | null;
  physicalUsedBytes: string | null;
  description: string | null;
  environment: { id: string; name: string } | null;
  location: { id: string; name: string } | null;
  _count?: { pools: number; volumes: number };
}

export function StoragePage() {
  const { hasPermission } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const [q, setQ] = useState("");
  const [vendor, setVendor] = useState("all");
  const [adapter, setAdapter] = useState("all");
  const [health, setHealth] = useState("all");
  const [environmentId, setEnvironmentId] = useState("all");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<StorageRow | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<StorageRow | null>(null);
  const [deleteAssetToo, setDeleteAssetToo] = useState(true);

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

  const filters = {
    page,
    pageSize,
    q: q || undefined,
    vendor: vendor === "all" ? undefined : vendor,
    adapter: adapter === "all" ? undefined : adapter,
    healthStatus: health === "all" ? undefined : health,
    environmentId: environmentId === "all" ? undefined : environmentId,
  };

  const systems = useQuery({
    queryKey: ["storage", filters],
    queryFn: () => api.get<ListResponse<StorageRow>>("/storage/systems", filters),
  });

  useEffect(() => {
    if (searchParams.get("new") === "1" && hasPermission("storage:write")) {
      setEditing(null);
      setFormOpen(true);
      searchParams.delete("new");
      setSearchParams(searchParams, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  const deleteMutation = useMutation({
    mutationFn: (system: StorageRow) =>
      api.delete(`/storage/systems/${system.id}?deleteAsset=${deleteAssetToo}`),
    onSuccess: async () => {
      toast.success("Storage system removed");
      setDeleteTarget(null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["storage"] }),
        queryClient.invalidateQueries({ queryKey: ["assets"] }),
        queryClient.invalidateQueries({ queryKey: ["dashboard"] }),
      ]);
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const totalCapacity = (systems.data?.data ?? []).reduce((sum, system) => sum + Number(system.totalBytes), 0);
  const usedCapacity = (systems.data?.data ?? []).reduce((sum, system) => sum + Number(system.usedBytes), 0);

  const columns: Array<Column<StorageRow>> = [
    {
      key: "name",
      header: "Storage system",
      render: (system) => (
        <div>
          <Link to={`/storage/${system.id}`} className="font-medium text-slate-900 hover:text-brand-600 hover:underline">
            {system.name}
          </Link>
          <p className="text-[11px] text-slate-400">
            {system.vendor}
            {system.model ? ` · ${system.model}` : ""}
            {system.managementIp ? ` · ${system.managementIp}` : ""}
          </p>
        </div>
      ),
    },
    { key: "adapter", header: "Adapter", render: (system) => <span className="text-xs text-slate-600">{humanize(system.adapter)}</span> },
    { key: "environment", header: "Environment", render: (system) => <span className="text-xs text-slate-600">{system.environment?.name ?? "—"}</span> },
    {
      key: "capacity",
      header: "Capacity",
      render: (system) => (
        <div className="w-44">
          <div className="mb-1 flex justify-between text-[11px] text-slate-500">
            <span>{formatBytes(system.usedBytes)}</span>
            <span>{formatBytes(system.totalBytes)}</span>
          </div>
          <ProgressBar value={system.usagePercent} />
        </div>
      ),
    },
    { key: "health", header: "Health", render: (system) => <StatusBadge status={system.healthStatus} /> },
    {
      key: "objects",
      header: "Pools / volumes",
      render: (system) => (
        <span className="text-xs text-slate-600">{system._count?.pools ?? 0} / {system._count?.volumes ?? 0}</span>
      ),
    },
    {
      key: "actions",
      header: "",
      align: "right",
      render: (system) => (
        <div onClick={(event) => event.stopPropagation()}>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Storage actions"
                onClick={(event) => event.stopPropagation()}
              >
                <MoreHorizontal className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuItem onSelect={() => navigate(`/storage/${system.id}`)}>View details</DropdownMenuItem>
              {hasPermission("storage:write") ? (
                <DropdownMenuItem onSelect={() => { setEditing(system); setFormOpen(true); }}>
                  <Pencil className="h-3.5 w-3.5" /> Edit
                </DropdownMenuItem>
              ) : null}
              {hasPermission("storage:delete") ? (
                <DropdownMenuItem destructive onSelect={() => { setDeleteAssetToo(true); setDeleteTarget(system); }}>
                  <Trash2 className="h-3.5 w-3.5" /> Remove
                </DropdownMenuItem>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      ),
    },
  ];

  return (
    <div>
      <PageHeader
        title="Storage"
        description="Capacity, pools, volumes and host mappings across Dell PowerStore, Unity, PowerProtect and generic storage."
        breadcrumbs={[{ label: "Inventory" }, { label: "Storage" }]}
        actions={
          <>
            <ExportMenu path="/export/storage-systems" query={{ ...filters, page: undefined, pageSize: undefined }} />
            {hasPermission("storage:write") ? (
              <Button variant="primary" size="sm" onClick={() => { setEditing(null); setFormOpen(true); }}>
                <Plus className="h-3.5 w-3.5" /> New storage system
              </Button>
            ) : null}
          </>
        }
        meta={
          <>
            <span className="rounded-md bg-slate-100 px-2 py-1 text-[11px] font-medium text-slate-600">
              {formatBytes(totalCapacity)} total
            </span>
            <span className="rounded-md bg-slate-100 px-2 py-1 text-[11px] font-medium text-slate-600">
              {formatBytes(usedCapacity)} used
            </span>
          </>
        }
      />

      <FilterBar className="mb-3">
        <SearchInput value={q} onChange={(value) => { setQ(value); setPage(1); }} placeholder="Search name, vendor, serial, IP…" className="w-full sm:w-72" />
        <FilterSelect value={vendor} onValueChange={(value) => { setVendor(value); setPage(1); }} placeholder="All vendors" options={["Dell", "NetApp", "Pure Storage", "HPE"].map((value) => ({ value, label: value }))} />
        <FilterSelect value={adapter} onValueChange={(value) => { setAdapter(value); setPage(1); }} placeholder="All adapters" options={["powerstore", "unity", "powerprotect", "generic_san", "nas", "other"].map((value) => ({ value, label: humanize(value) }))} />
        <FilterSelect value={health} onValueChange={(value) => { setHealth(value); setPage(1); }} placeholder="All health states" options={["healthy", "warning", "critical", "unknown"].map((value) => ({ value, label: humanize(value) }))} />
        <FilterSelect value={environmentId} onValueChange={(value) => { setEnvironmentId(value); setPage(1); }} placeholder="All environments" options={(environments.data?.data ?? []).map((environment) => ({ value: environment.id, label: environment.name }))} />
      </FilterBar>

      <DataTable
        columns={columns}
        rows={systems.data?.data ?? []}
        getRowId={(system) => system.id}
        loading={systems.isLoading}
        error={systems.error as Error | null}
        onRetry={() => void systems.refetch()}
        onRowClick={(system) => navigate(`/storage/${system.id}`)}
        emptyTitle="No storage systems"
        emptyDescription="Add a storage system to track capacity, pools, volumes and host mappings."
        emptyIcon={Database}
        emptyAction={
          hasPermission("storage:write") ? (
            <Button variant="primary" size="sm" onClick={() => { setEditing(null); setFormOpen(true); }}>
              <Plus className="h-3.5 w-3.5" /> New storage system
            </Button>
          ) : undefined
        }
        footer={
          systems.data?.meta ? (
            <TableFooter
              page={systems.data.meta.page}
              pageSize={systems.data.meta.pageSize}
              total={systems.data.meta.total}
              totalPages={systems.data.meta.totalPages}
              onPageChange={setPage}
              onPageSizeChange={(size) => { setPageSize(size); setPage(1); }}
            />
          ) : null
        }
      />

      <StorageFormModal
        key={editing?.id ?? "new"}
        open={formOpen}
        onOpenChange={(open) => { setFormOpen(open); if (!open) setEditing(null); }}
        system={editing}
        environments={environments.data?.data ?? []}
        locations={locations.data?.data ?? []}
        onSaved={async (created) => {
          await queryClient.invalidateQueries({ queryKey: ["storage"] });
          await queryClient.invalidateQueries({ queryKey: ["dashboard"] });
          setFormOpen(false);
          if (created && !editing) navigate(`/storage/${created}`);
          setEditing(null);
        }}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => { if (!open) { setDeleteTarget(null); setDeleteAssetToo(true); } }}
        title="Remove this storage system?"
        description={
          deleteTarget
            ? `${deleteTarget.name} will be hidden from the storage inventory. Pools and volume records are retained for audit.`
            : ""
        }
        confirmLabel="Remove"
        destructive
        loading={deleteMutation.isPending}
        onConfirm={() => deleteTarget && deleteMutation.mutate(deleteTarget)}
      >
        <label className="flex items-start gap-2 text-xs text-slate-600">
          <Checkbox
            checked={deleteAssetToo}
            onCheckedChange={(checked) => setDeleteAssetToo(checked === true)}
            className="mt-0.5"
          />
          <span>
            Also remove the linked asset from inventory
            <span className="block text-[11px] text-slate-400">
              Uncheck to keep the asset if it is maintained independently.
            </span>
          </span>
        </label>
      </ConfirmDialog>
    </div>
  );
}

const GB = 1024 ** 3;

function StorageFormModal({
  open,
  onOpenChange,
  system,
  environments,
  locations,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  system: StorageRow | null;
  environments: ReferenceItem[];
  locations: ReferenceItem[];
  onSaved: (createdId?: string) => void;
}) {
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const onSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    const payload = formToPayload(event.currentTarget);
    if (payload.totalGb !== undefined) payload.totalBytes = Math.round(Number(payload.totalGb) * GB);
    if (payload.usedGb !== undefined) payload.usedBytes = Math.round(Number(payload.usedGb) * GB);
    delete payload.totalGb;
    delete payload.usedGb;
    try {
      const response = system
        ? await api.patch<{ data: { id: string } }>(`/storage/systems/${system.id}`, payload)
        : await api.post<{ data: { id: string } }>("/storage/systems", payload);
      toast.success(system ? "Storage system updated" : "Storage system created");
      onSaved(response.data.id);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Unable to save the storage system");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={system ? `Edit ${system.name}` : "New storage system"}
      description="A matching asset record is created automatically so this system appears in the CMDB."
      size="lg"
      footer={
        <>
          <Button variant="outline" type="button" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button variant="primary" type="submit" form="storage-form" loading={submitting}>
            {system ? "Save changes" : "Create storage system"}
          </Button>
        </>
      }
    >
      <form id="storage-form" onSubmit={onSubmit} className="space-y-4">
        {error ? <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{error}</div> : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name" required>
            <Input name="name" required defaultValue={system?.name ?? ""} placeholder="PowerStore 5000T" />
          </Field>
          <Field label="Vendor" required>
            <Input name="vendor" required defaultValue={system?.vendor ?? ""} placeholder="Dell" />
          </Field>
          <Field label="Model">
            <Input name="model" defaultValue={system?.model ?? ""} />
          </Field>
          <Field label="Serial number">
            <Input name="serialNumber" defaultValue={system?.serialNumber ?? ""} />
          </Field>
          <Field label="Management IP">
            <Input name="managementIp" defaultValue={system?.managementIp ?? ""} placeholder="10.0.0.20" />
          </Field>
          <Field label="Firmware version">
            <Input name="firmwareVersion" defaultValue={system?.firmwareVersion ?? ""} />
          </Field>
          <Field label="Adapter">
            <NativeSelect name="adapter" defaultValue={system?.adapter ?? "other"}>
              {["powerstore", "unity", "powerprotect", "generic_san", "nas", "other"].map((value) => (
                <option key={value} value={value}>{humanize(value)}</option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Health">
            <NativeSelect name="healthStatus" defaultValue={system?.healthStatus ?? "unknown"}>
              {["healthy", "warning", "critical", "unknown"].map((value) => (
                <option key={value} value={value}>{humanize(value)}</option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Environment">
            <NativeSelect name="environmentId" defaultValue={system?.environment?.id ?? ""}>
              <option value="">Unassigned</option>
              {environments.map((environment) => <option key={environment.id} value={environment.id}>{environment.name}</option>)}
            </NativeSelect>
          </Field>
          <Field label="Location">
            <NativeSelect name="locationId" defaultValue={system?.location?.id ?? ""}>
              <option value="">Unassigned</option>
              {locations.map((location) => <option key={location.id} value={location.id}>{location.name}</option>)}
            </NativeSelect>
          </Field>
          <Field label="Total capacity (GB)">
            <Input name="totalGb" type="number" min={0} defaultValue={system ? Math.round(Number(system.totalBytes) / GB) : ""} />
          </Field>
          <Field label="Used capacity (GB)">
            <Input name="usedGb" type="number" min={0} defaultValue={system ? Math.round(Number(system.usedBytes) / GB) : ""} />
          </Field>
          <Field label="Description" className="sm:col-span-2">
            <Textarea name="description" rows={2} defaultValue={system?.description ?? ""} />
          </Field>
        </div>
      </form>
    </Modal>
  );
}
