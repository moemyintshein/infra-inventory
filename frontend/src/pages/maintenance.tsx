import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, Paperclip, Plus, Trash2, Upload, Wrench } from "lucide-react";
import { toast } from "sonner";
import { api, downloadFile, type ListResponse } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatDateTime, humanize } from "@/lib/utils";
import { formToPayload } from "@/lib/forms";
import { DataTable, TableFooter, type Column } from "@/components/shared/table";
import { FilterBar, PageHeader, SearchInput, StatusBadge } from "@/components/shared/common";
import { Button, Field, Input, Textarea } from "@/components/ui/primitives";
import { ConfirmDialog, Modal } from "@/components/ui/dialog";
import { FilterSelect, NativeSelect } from "@/components/ui/select";

type AnyRecord = Record<string, unknown>;

interface MaintenanceRow {
  id: string;
  title: string;
  description: string | null;
  type: string;
  startTime: string;
  endTime: string | null;
  performedBy: string | null;
  result: string;
  remarks: string | null;
  asset: { id: string; hostname: string; displayName: string | null };
  attachments: AnyRecord[];
}

export function MaintenancePage() {
  const { hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const [q, setQ] = useState("");
  const [type, setType] = useState("all");
  const [result, setResult] = useState("all");
  const [upcoming, setUpcoming] = useState<"false" | "true">("false");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<MaintenanceRow | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<MaintenanceRow | null>(null);
  const [attachmentsTarget, setAttachmentsTarget] = useState<MaintenanceRow | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  const assets = useQuery({
    queryKey: ["assets", "lookup"],
    queryFn: () => api.get<{ data: Array<{ id: string; hostname: string; displayName: string | null }> }>("/assets/lookup"),
    enabled: formOpen,
  });

  const filters = {
    page,
    pageSize,
    q: q || undefined,
    type: type === "all" ? undefined : type,
    result: result === "all" ? undefined : result,
    upcoming: upcoming === "true" ? "true" : undefined,
  };

  const records = useQuery({
    queryKey: ["maintenance", filters],
    queryFn: () => api.get<ListResponse<MaintenanceRow>>("/maintenance", filters),
  });

  useEffect(() => {
    if (searchParams.get("new") === "1" && hasPermission("maintenance:write")) {
      setEditing(null);
      setFormOpen(true);
      searchParams.delete("new");
      setSearchParams(searchParams, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  const invalidate = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["maintenance"] }),
      queryClient.invalidateQueries({ queryKey: ["dashboard"] }),
    ]);
  };

  const deleteRecord = useMutation({
    mutationFn: (id: string) => api.delete(`/maintenance/${id}`),
    onSuccess: async () => { toast.success("Maintenance record removed"); setDeleteTarget(null); await invalidate(); },
    onError: (error: Error) => toast.error(error.message),
  });

  const removeAttachment = useMutation({
    mutationFn: ({ recordId, attachmentId }: { recordId: string; attachmentId: string }) =>
      api.delete(`/maintenance/${recordId}/attachments/${attachmentId}`),
    onSuccess: async () => { toast.success("Attachment removed"); await invalidate(); },
    onError: (error: Error) => toast.error(error.message),
  });

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    const payload = formToPayload(event.currentTarget);
    for (const field of ["startTime", "endTime"]) {
      const value = payload[field];
      if (typeof value === "string" && value) payload[field] = new Date(value).toISOString();
    }
    try {
      if (editing) await api.patch(`/maintenance/${editing.id}`, payload);
      else await api.post("/maintenance", payload);
      toast.success(editing ? "Maintenance record updated" : "Maintenance record created");
      await invalidate();
      setFormOpen(false);
      setEditing(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Unable to save the record");
    }
  };

  const uploadAttachment = async (record: MaintenanceRow, file: File) => {
    setUploading(true);
    const form = new FormData();
    form.append("file", file);
    try {
      const response = await api.upload<{ data: Record<string, unknown> }>(`/maintenance/${record.id}/attachments`, form);
      toast.success("Attachment uploaded");
      await invalidate();
      setAttachmentsTarget((current) =>
        current ? { ...current, attachments: [response.data, ...current.attachments] } : current,
      );
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setUploading(false);
    }
  };

  const columns: Array<Column<MaintenanceRow>> = [
    {
      key: "title",
      header: "Maintenance",
      render: (record) => (
        <div>
          <p className="font-medium text-slate-900">{record.title}</p>
          <p className="text-[11px] text-slate-400">{record.asset.displayName ?? record.asset.hostname}</p>
        </div>
      ),
    },
    { key: "type", header: "Type", render: (record) => <span className="text-xs text-slate-600">{humanize(record.type)}</span> },
    { key: "startTime", header: "Start", render: (record) => <span className="text-xs text-slate-600">{formatDateTime(record.startTime)}</span> },
    { key: "endTime", header: "End", render: (record) => <span className="text-xs text-slate-600">{record.endTime ? formatDateTime(record.endTime) : "Open"}</span> },
    { key: "performedBy", header: "Performed by", render: (record) => <span className="text-xs text-slate-600">{record.performedBy ?? "—"}</span> },
    { key: "result", header: "Result", render: (record) => <StatusBadge status={record.result} /> },
    {
      key: "attachments",
      header: "Files",
      render: (record) => (
        <Button variant="ghost" size="xs" onClick={() => setAttachmentsTarget(record)}>
          <Paperclip className="h-3 w-3" /> {record.attachments.length}
        </Button>
      ),
    },
    {
      key: "actions",
      header: "",
      align: "right",
      render: (record) => (
        <div className="flex justify-end gap-1">
          {hasPermission("maintenance:write") ? (
            <Button variant="ghost" size="xs" onClick={() => { setEditing(record); setFormOpen(true); }}>Edit</Button>
          ) : null}
          {hasPermission("maintenance:delete") ? (
            <Button variant="ghost" size="icon-sm" onClick={() => setDeleteTarget(record)} aria-label="Delete record">
              <Trash2 className="h-3.5 w-3.5 text-slate-400" />
            </Button>
          ) : null}
        </div>
      ),
    },
  ];

  return (
    <div>
      <PageHeader
        title="Maintenance"
        description="Planned and completed maintenance activity, with attachments and outcome tracking."
        breadcrumbs={[{ label: "CMDB" }, { label: "Maintenance" }]}
        actions={
          hasPermission("maintenance:write") ? (
            <Button variant="primary" size="sm" onClick={() => { setEditing(null); setFormOpen(true); }}>
              <Plus className="h-3.5 w-3.5" /> New record
            </Button>
          ) : null
        }
      />

      <FilterBar className="mb-3">
        <SearchInput value={q} onChange={(value) => { setQ(value); setPage(1); }} placeholder="Search title, asset or engineer…" className="w-full sm:w-72" />
        <FilterSelect value={type} onValueChange={(value) => { setType(value); setPage(1); }} placeholder="All types" options={["preventive", "corrective", "emergency", "inspection", "upgrade", "other"].map((value) => ({ value, label: humanize(value) }))} />
        <FilterSelect value={result} onValueChange={(value) => { setResult(value); setPage(1); }} placeholder="All results" options={["success", "partial", "failed", "pending"].map((value) => ({ value, label: humanize(value) }))} />
        <FilterSelect value={upcoming} onValueChange={(value) => { setUpcoming(value as "false" | "true"); setPage(1); }} placeholder="All records" options={[{ value: "true", label: "Upcoming only" }, { value: "false", label: "All records" }]} />
      </FilterBar>

      <DataTable
        columns={columns}
        rows={records.data?.data ?? []}
        getRowId={(record) => record.id}
        loading={records.isLoading}
        error={records.error as Error | null}
        onRetry={() => void records.refetch()}
        emptyTitle="No maintenance records"
        emptyDescription="Schedule preventive work or document completed maintenance against an asset."
        emptyIcon={Wrench}
        emptyAction={hasPermission("maintenance:write") ? <Button variant="primary" size="sm" onClick={() => { setEditing(null); setFormOpen(true); }}><Plus className="h-3.5 w-3.5" /> New record</Button> : undefined}
        footer={
          records.data?.meta ? (
            <TableFooter page={records.data.meta.page} pageSize={records.data.meta.pageSize} total={records.data.meta.total} totalPages={records.data.meta.totalPages} onPageChange={setPage} onPageSizeChange={(size) => { setPageSize(size); setPage(1); }} />
          ) : null
        }
      />

      <Modal open={formOpen} onOpenChange={setFormOpen} title={editing ? "Edit maintenance record" : "New maintenance record"} size="lg" footer={<><Button variant="outline" onClick={() => setFormOpen(false)}>Cancel</Button><Button variant="primary" type="submit" form="maintenance-form">{editing ? "Save changes" : "Create record"}</Button></>}>
        <form id="maintenance-form" onSubmit={(event) => void submit(event)} className="space-y-3">
          {error ? <p className="rounded bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p> : null}
          {!editing ? (
            <Field label="Asset" required>
              <NativeSelect name="assetId" required defaultValue="">
                <option value="" disabled>Select asset</option>
                {(assets.data?.data ?? []).map((asset) => <option key={asset.id} value={asset.id}>{asset.hostname}{asset.displayName ? ` — ${asset.displayName}` : ""}</option>)}
              </NativeSelect>
            </Field>
          ) : null}
          <Field label="Title" required><Input name="title" required defaultValue={editing?.title ?? ""} /></Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Type">
              <NativeSelect name="type" defaultValue={editing?.type ?? "preventive"}>
                {["preventive", "corrective", "emergency", "inspection", "upgrade", "other"].map((value) => <option key={value} value={value}>{humanize(value)}</option>)}
              </NativeSelect>
            </Field>
            <Field label="Result">
              <NativeSelect name="result" defaultValue={editing?.result ?? "pending"}>
                {["success", "partial", "failed", "pending"].map((value) => <option key={value} value={value}>{humanize(value)}</option>)}
              </NativeSelect>
            </Field>
            <Field label="Start time" required>
              <Input name="startTime" type="datetime-local" required defaultValue={editing?.startTime ? editing.startTime.slice(0, 16) : ""} />
            </Field>
            <Field label="End time">
              <Input name="endTime" type="datetime-local" defaultValue={editing?.endTime ? editing.endTime.slice(0, 16) : ""} />
            </Field>
            <Field label="Performed by"><Input name="performedBy" defaultValue={editing?.performedBy ?? ""} /></Field>
          </div>
          <Field label="Description"><Textarea name="description" rows={2} defaultValue={editing?.description ?? ""} /></Field>
          <Field label="Remarks"><Textarea name="remarks" rows={2} defaultValue={editing?.remarks ?? ""} /></Field>
        </form>
      </Modal>

      <Modal open={Boolean(attachmentsTarget)} onOpenChange={(open) => !open && setAttachmentsTarget(null)} title="Maintenance attachments" description={attachmentsTarget ? `${attachmentsTarget.title} · ${attachmentsTarget.asset.hostname}` : ""}>
        {hasPermission("maintenance:write") && attachmentsTarget ? (
          <label className="mb-3 flex cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-dashed border-slate-300 px-3 py-2 text-xs text-slate-500 hover:bg-slate-50">
            <Upload className="h-3.5 w-3.5" /> {uploading ? "Uploading…" : "Upload attachment"}
            <input
              type="file"
              className="hidden"
              disabled={uploading}
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file && attachmentsTarget) void uploadAttachment(attachmentsTarget, file);
                event.target.value = "";
              }}
            />
          </label>
        ) : null}
        <ul className="divide-y divide-slate-100">
          {(attachmentsTarget?.attachments ?? []).map((attachment) => (
            <li key={String(attachment.id)} className="flex items-center justify-between gap-2 py-1.5">
              <button
                type="button"
                className="flex min-w-0 items-center gap-1.5 text-left text-xs text-slate-700 hover:text-brand-600"
                onClick={() => attachmentsTarget && void downloadFile(`/maintenance/${attachmentsTarget.id}/attachments/${String(attachment.id)}/download`)}
              >
                <Paperclip className="h-3 w-3 text-slate-400" />
                <span className="truncate">{String(attachment.filename)}</span>
                <Download className="h-3 w-3 text-slate-300" />
              </button>
              {attachmentsTarget && hasPermission("maintenance:delete") ? (
                <Button variant="ghost" size="icon-sm" onClick={() => removeAttachment.mutate({ recordId: attachmentsTarget.id, attachmentId: String(attachment.id) })} aria-label="Remove attachment">
                  <Trash2 className="h-3 w-3 text-slate-400" />
                </Button>
              ) : null}
            </li>
          ))}
          {(attachmentsTarget?.attachments ?? []).length === 0 ? <li className="py-4 text-center text-xs text-slate-500">No attachments.</li> : null}
        </ul>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title="Delete maintenance record?"
        description={deleteTarget ? `${deleteTarget.title} will be removed from the maintenance history.` : ""}
        confirmLabel="Delete record"
        destructive
        loading={deleteRecord.isPending}
        onConfirm={() => deleteTarget && deleteRecord.mutate(deleteTarget.id)}
      />
    </div>
  );
}
