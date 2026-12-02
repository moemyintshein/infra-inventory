import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { LayoutGrid, MoreHorizontal, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { api, type ListResponse } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { humanize } from "@/lib/utils";
import { formToPayload } from "@/lib/forms";
import { DataTable, TableFooter, type Column } from "@/components/shared/table";
import { FilterBar, PageHeader, SearchInput, StatusBadge } from "@/components/shared/common";
import { ExportMenu } from "@/components/shared/export-menu";
import { Button, Field, Input, Textarea } from "@/components/ui/primitives";
import { Modal, ConfirmDialog } from "@/components/ui/dialog";
import { FilterSelect, NativeSelect } from "@/components/ui/select";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/overlays";
import type { ReferenceItem } from "@/lib/types";

interface ApplicationRow {
  id: string;
  name: string;
  code: string;
  description: string | null;
  category: string | null;
  criticality: string;
  status: string;
  environment: { id: string; name: string } | null;
  businessOwner: string | null;
  technicalOwner: string | null;
  ownerEmail: string | null;
  productionUrl: string | null;
  _count?: { servers: number };
}

export function ApplicationsPage() {
  const { hasPermission } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const [q, setQ] = useState("");
  const [environmentId, setEnvironmentId] = useState("all");
  const [status, setStatus] = useState("all");
  const [criticality, setCriticality] = useState("all");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<ApplicationRow | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ApplicationRow | null>(null);

  const environments = useQuery({
    queryKey: ["reference", "environments"],
    queryFn: () => api.get<{ data: ReferenceItem[] }>("/reference/environments"),
    staleTime: 5 * 60_000,
  });

  const filters = {
    page,
    pageSize,
    q: q || undefined,
    environmentId: environmentId === "all" ? undefined : environmentId,
    status: status === "all" ? undefined : status,
    criticality: criticality === "all" ? undefined : criticality,
  };

  const applications = useQuery({
    queryKey: ["applications", filters],
    queryFn: () => api.get<ListResponse<ApplicationRow>>("/applications", filters),
  });

  useEffect(() => {
    if (searchParams.get("new") === "1" && hasPermission("application:write")) {
      setEditing(null);
      setFormOpen(true);
      searchParams.delete("new");
      setSearchParams(searchParams, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  const deleteMutation = useMutation({
    mutationFn: (application: ApplicationRow) => api.delete(`/applications/${application.id}`),
    onSuccess: async () => {
      toast.success("Application archived");
      setDeleteTarget(null);
      await queryClient.invalidateQueries({ queryKey: ["applications"] });
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const columns: Array<Column<ApplicationRow>> = [
    {
      key: "name",
      header: "Application",
      render: (app) => (
        <div>
          <Link to={`/applications/${app.id}`} className="font-medium text-slate-900 hover:text-brand-600 hover:underline">
            {app.name}
          </Link>
          <p className="text-[11px] text-slate-400">
            {app.code}
            {app.category ? ` · ${app.category}` : ""}
          </p>
        </div>
      ),
    },
    { key: "criticality", header: "Criticality", render: (app) => <StatusBadge status={app.criticality} /> },
    { key: "status", header: "Status", render: (app) => <StatusBadge status={app.status} /> },
    { key: "environment", header: "Environment", render: (app) => <span className="text-xs text-slate-600">{app.environment?.name ?? "—"}</span> },
    {
      key: "owners",
      header: "Ownership",
      render: (app) => (
        <div className="text-xs">
          <p className="text-slate-700">{app.businessOwner ?? app.technicalOwner ?? "—"}</p>
          <p className="text-[11px] text-slate-400">{app.ownerEmail ?? ""}</p>
        </div>
      ),
    },
    { key: "servers", header: "Servers", align: "right", render: (app) => <span className="text-xs text-slate-600">{app._count?.servers ?? 0}</span> },
    {
      key: "actions",
      header: "",
      align: "right",
      render: (app) => (
        <div onClick={(event) => event.stopPropagation()}>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label="Application actions">
                <MoreHorizontal className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuItem onSelect={() => navigate(`/applications/${app.id}`)}>View application</DropdownMenuItem>
              {hasPermission("application:write") ? (
                <DropdownMenuItem onSelect={() => { setEditing(app); setFormOpen(true); }}>
                  <Pencil className="h-3.5 w-3.5" /> Edit
                </DropdownMenuItem>
              ) : null}
              {hasPermission("application:delete") ? (
                <DropdownMenuItem destructive onSelect={() => setDeleteTarget(app)}>
                  <Trash2 className="h-3.5 w-3.5" /> Retire application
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
        title="Applications"
        description="Business applications, ownership, criticality and the infrastructure they depend on."
        breadcrumbs={[{ label: "Inventory" }, { label: "Applications" }]}
        actions={
          <>
            <ExportMenu path="/export/applications" query={{ ...filters, page: undefined, pageSize: undefined }} />
            {hasPermission("application:write") ? (
              <Button variant="primary" size="sm" onClick={() => { setEditing(null); setFormOpen(true); }}>
                <Plus className="h-3.5 w-3.5" /> New application
              </Button>
            ) : null}
          </>
        }
      />

      <FilterBar className="mb-3">
        <SearchInput value={q} onChange={(value) => { setQ(value); setPage(1); }} placeholder="Search name, code or owner…" className="w-full sm:w-72" />
        <FilterSelect value={environmentId} onValueChange={(value) => { setEnvironmentId(value); setPage(1); }} placeholder="All environments" options={(environments.data?.data ?? []).map((environment) => ({ value: environment.id, label: environment.name }))} />
        <FilterSelect value={status} onValueChange={(value) => { setStatus(value); setPage(1); }} placeholder="All statuses" options={["active", "inactive", "maintenance", "retired", "decommissioned"].map((value) => ({ value, label: humanize(value) }))} />
        <FilterSelect value={criticality} onValueChange={(value) => { setCriticality(value); setPage(1); }} placeholder="All criticalities" options={["low", "medium", "high", "critical"].map((value) => ({ value, label: humanize(value) }))} />
      </FilterBar>

      <DataTable
        columns={columns}
        rows={applications.data?.data ?? []}
        getRowId={(app) => app.id}
        loading={applications.isLoading}
        error={applications.error as Error | null}
        onRetry={() => void applications.refetch()}
        onRowClick={(app) => navigate(`/applications/${app.id}`)}
        emptyTitle="No applications found"
        emptyDescription="Register your first business application to connect infrastructure to the services it delivers."
        emptyIcon={LayoutGrid}
        emptyAction={
          hasPermission("application:write") ? (
            <Button variant="primary" size="sm" onClick={() => { setEditing(null); setFormOpen(true); }}>
              <Plus className="h-3.5 w-3.5" /> New application
            </Button>
          ) : undefined
        }
        footer={
          applications.data?.meta ? (
            <TableFooter
              page={applications.data.meta.page}
              pageSize={applications.data.meta.pageSize}
              total={applications.data.meta.total}
              totalPages={applications.data.meta.totalPages}
              onPageChange={setPage}
              onPageSizeChange={(size) => { setPageSize(size); setPage(1); }}
            />
          ) : null
        }
      />

      <ApplicationFormModal
        key={editing?.id ?? "new"}
        open={formOpen}
        onOpenChange={(open) => { setFormOpen(open); if (!open) setEditing(null); }}
        application={editing}
        environments={environments.data?.data ?? []}
        onSaved={() => {
          void queryClient.invalidateQueries({ queryKey: ["applications"] });
          setFormOpen(false);
          setEditing(null);
        }}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title="Retire this application?"
        description={deleteTarget ? `${deleteTarget.name} will be soft-deleted and marked as decommissioned. Server links and dependencies are retained for audit.` : ""}
        confirmLabel="Retire application"
        destructive
        loading={deleteMutation.isPending}
        onConfirm={() => deleteTarget && deleteMutation.mutate(deleteTarget)}
      />
    </div>
  );
}

function ApplicationFormModal({
  open,
  onOpenChange,
  application,
  environments,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  application: ApplicationRow | null;
  environments: ReferenceItem[];
  onSaved: () => void;
}) {
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const onSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    const payload = formToPayload(event.currentTarget);
    try {
      if (application) await api.patch(`/applications/${application.id}`, payload);
      else await api.post("/applications", payload);
      toast.success(application ? "Application updated" : "Application created");
      onSaved();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Unable to save the application");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={application ? `Edit ${application.name}` : "New application"}
      description="Applications define ownership, criticality and the services your infrastructure supports."
      size="lg"
      footer={
        <>
          <Button variant="outline" type="button" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button variant="primary" type="submit" form="application-form" loading={submitting}>
            {application ? "Save changes" : "Create application"}
          </Button>
        </>
      }
    >
      <form id="application-form" onSubmit={onSubmit} className="space-y-4">
        {error ? <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{error}</div> : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Application name" required>
            <Input name="name" required defaultValue={application?.name ?? ""} placeholder="Payroll" />
          </Field>
          <Field label="Application code" required hint="Unique short code, e.g. PAYROLL">
            <Input name="code" required defaultValue={application?.code ?? ""} placeholder="PAYROLL" />
          </Field>
          <Field label="Category">
            <Input name="category" defaultValue={application?.category ?? ""} placeholder="Business" />
          </Field>
          <Field label="Environment">
            <NativeSelect name="environmentId" defaultValue={application?.environment?.id ?? ""}>
              <option value="">Unassigned</option>
              {environments.map((environment) => (
                <option key={environment.id} value={environment.id}>{environment.name}</option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Criticality">
            <NativeSelect name="criticality" defaultValue={application?.criticality ?? "medium"}>
              {["low", "medium", "high", "critical"].map((value) => (
                <option key={value} value={value}>{humanize(value)}</option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Status">
            <NativeSelect name="status" defaultValue={application?.status ?? "active"}>
              {["active", "inactive", "maintenance", "retired", "decommissioned"].map((value) => (
                <option key={value} value={value}>{humanize(value)}</option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Business owner">
            <Input name="businessOwner" defaultValue={application?.businessOwner ?? ""} />
          </Field>
          <Field label="Technical owner">
            <Input name="technicalOwner" defaultValue={application?.technicalOwner ?? ""} />
          </Field>
          <Field label="Owner email">
            <Input name="ownerEmail" type="email" defaultValue={application?.ownerEmail ?? ""} />
          </Field>
          <Field label="Owner phone">
            <Input name="ownerPhone" defaultValue={(application as unknown as { ownerPhone?: string })?.ownerPhone ?? ""} />
          </Field>
          <Field label="Production URL" className="sm:col-span-2">
            <Input name="productionUrl" type="url" defaultValue={application?.productionUrl ?? ""} placeholder="https://app.example.com" />
          </Field>
          <Field label="UAT URL">
            <Input name="uatUrl" type="url" defaultValue={(application as unknown as { uatUrl?: string })?.uatUrl ?? ""} />
          </Field>
          <Field label="SIT URL">
            <Input name="sitUrl" type="url" defaultValue={(application as unknown as { sitUrl?: string })?.sitUrl ?? ""} />
          </Field>
          <Field label="Description" className="sm:col-span-2">
            <Textarea name="description" rows={3} defaultValue={application?.description ?? ""} />
          </Field>
        </div>
      </form>
    </Modal>
  );
}
