import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, Download, FileSpreadsheet, Upload } from "lucide-react";
import { toast } from "sonner";
import { api, downloadFile, type ListResponse } from "@/lib/api";
import { humanize } from "@/lib/utils";
import { SectionCard, StatusBadge } from "@/components/shared/common";
import { Button } from "@/components/ui/primitives";
import { NativeSelect } from "@/components/ui/select";

type ImportType = "server" | "storage" | "network" | "application" | "ip";

interface PreviewResult {
  importJobId: string;
  entity: string;
  headers: string[];
  totalRows: number;
  validRows: number;
  duplicateRows: number;
  errorRows: number;
  preview: Array<{ rowNumber: number; data: Record<string, unknown>; duplicate: boolean; errors: Array<{ field?: string; message: string }> }>;
  errors: Array<{ rowNumber: number; field?: string; message: string }>;
}

interface ImportJobRow {
  id: string;
  type: string;
  filename: string;
  status: string;
  totalRows: number;
  createdRows: number;
  updatedRows: number;
  skippedRows: number;
  errorRows: number;
  createdAt: string;
  createdBy: { email: string } | null;
}

export function ImportTab() {
  const queryClient = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);
  const [type, setType] = useState<ImportType>("server");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<PreviewResult | null>(null);
  const [mode, setMode] = useState<"upsert" | "skip">("upsert");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const history = useQuery({
    queryKey: ["import-jobs"],
    queryFn: () => api.get<ListResponse<ImportJobRow>>("/import/jobs", { page: 1, pageSize: 20 }),
  });

  const runPreview = async () => {
    if (!file) {
      setError("Choose a CSV or XLSX file first");
      return;
    }
    setBusy(true);
    setError(null);
    setPreview(null);
    const form = new FormData();
    form.append("type", type);
    form.append("file", file);
    try {
      const response = await api.upload<{ data: PreviewResult }>("/import/preview", form);
      setPreview(response.data);
      toast.success(`${response.data.validRows} of ${response.data.totalRows} row(s) validated`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Preview failed");
    } finally {
      setBusy(false);
    }
  };

  const commit = useMutation({
    mutationFn: () => api.post<{ data: { created: number; updated: number; skipped: number } }>(`/import/${preview!.importJobId}/commit`, { mode }),
    onSuccess: async (response) => {
      toast.success(`Import complete: ${response.data.created} created, ${response.data.updated} updated, ${response.data.skipped} skipped`);
      setPreview(null);
      setFile(null);
      if (fileRef.current) fileRef.current.value = "";
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["import-jobs"] }),
        queryClient.invalidateQueries({ queryKey: ["assets"] }),
        queryClient.invalidateQueries({ queryKey: ["dashboard"] }),
      ]);
    },
    onError: (error: Error) => toast.error(error.message),
  });

  return (
    <div className="space-y-4">
      <SectionCard title="Import inventory" description="Upload a CSV or XLSX file, review the validated preview, then commit transactionally.">
        <div className="grid gap-3 sm:grid-cols-[200px_1fr_auto] sm:items-end">
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-slate-700">Inventory type</span>
            <NativeSelect value={type} onChange={(event) => { setType(event.target.value as ImportType); setPreview(null); }} className="h-9 text-sm">
              {["server", "storage", "network", "application", "ip"].map((value) => (
                <option key={value} value={value}>{humanize(value)} inventory</option>
              ))}
            </NativeSelect>
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-slate-700">File</span>
            <input
              ref={fileRef}
              type="file"
              accept=".csv,.xlsx,.xls"
              onChange={(event) => { setFile(event.target.files?.[0] ?? null); setPreview(null); }}
              className="block w-full text-xs text-slate-600 file:mr-3 file:rounded-md file:border file:border-slate-300 file:bg-white file:px-2.5 file:py-1.5 file:text-xs file:font-medium file:text-slate-700 hover:file:bg-slate-50"
            />
          </label>
          <Button variant="primary" onClick={() => void runPreview()} loading={busy}>
            <Upload className="h-3.5 w-3.5" /> Validate file
          </Button>
        </div>

        <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
          <button type="button" className="flex items-center gap-1 text-brand-600 hover:underline" onClick={() => void downloadFile(`/import/templates/${type}`)}>
            <Download className="h-3 w-3" /> Download {type} template
          </button>
          <span>·</span>
          <span>Maximum 5,000 rows per file. Empty optional columns are ignored.</span>
        </div>

        {error ? <div className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{error}</div> : null}

        {preview ? (
          <div className="mt-4 space-y-3">
            <div className="grid gap-2 sm:grid-cols-4">
              <Metric label="Total rows" value={preview.totalRows} />
              <Metric label="Valid" value={preview.validRows} tone="green" />
              <Metric label="Existing (will update)" value={preview.duplicateRows} tone="amber" />
              <Metric label="Errors" value={preview.errorRows} tone={preview.errorRows > 0 ? "red" : "default"} />
            </div>

            {preview.errors.length > 0 ? (
              <div className="rounded-lg border border-red-200 bg-red-50/60 p-3">
                <p className="mb-1 flex items-center gap-1 text-xs font-semibold text-red-700">
                  <AlertTriangle className="h-3.5 w-3.5" /> Validation errors (first {preview.errors.length})
                </p>
                <ul className="max-h-40 space-y-0.5 overflow-y-auto text-[11px] text-red-700">
                  {preview.errors.map((issue, index) => (
                    <li key={index}>Row {issue.rowNumber}{issue.field ? ` · ${issue.field}` : ""}: {issue.message}</li>
                  ))}
                </ul>
                <p className="mt-1 text-[11px] text-red-600">Correct the file and upload it again — imports are all-or-nothing.</p>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-700">
                <CheckCircle2 className="h-3.5 w-3.5" /> All rows validated. Choose how to handle existing records, then commit.
                <div className="ml-auto flex items-center gap-2">
                  <NativeSelect value={mode} onChange={(event) => setMode(event.target.value as "upsert" | "skip")} className="h-7 w-40 text-[11px]">
                    <option value="upsert">Update existing</option>
                    <option value="skip">Skip existing</option>
                  </NativeSelect>
                  <Button variant="primary" size="sm" loading={commit.isPending} onClick={() => commit.mutate()}>
                    Commit import
                  </Button>
                </div>
              </div>
            )}

            <div className="max-h-72 overflow-auto rounded-lg border border-slate-200">
              <table className="w-full min-w-[800px] text-sm">
                <thead className="sticky top-0">
                  <tr className="table-header">
                    <th className="px-2 py-1.5 font-semibold">Row</th>
                    {preview.headers.map((header) => <th key={header} className="whitespace-nowrap px-2 py-1.5 font-semibold">{header}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {preview.preview.map((row) => (
                    <tr key={row.rowNumber}>
                      <td className="border-b border-slate-100 px-2 py-1.5 text-[11px] text-slate-500">{row.rowNumber}</td>
                      {preview.headers.map((header) => (
                        <td key={header} className="whitespace-nowrap border-b border-slate-100 px-2 py-1.5 text-[11px] text-slate-700">
                          {String(row.data[header] ?? "—")}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : null}
      </SectionCard>

      <SectionCard title="Import history" description="Every import is recorded with row-level counts and any errors.">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead>
              <tr className="table-header">
                {["Type", "File", "Status", "Rows", "Created", "Updated", "Skipped", "Errors", "By", "When"].map((header) => (
                  <th key={header} className="px-2.5 py-2 font-semibold">{header}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {(history.data?.data ?? []).map((job) => (
                <tr key={job.id}>
                  <td className="border-b border-slate-100 px-2.5 py-2 text-xs text-slate-700">{humanize(job.type)}</td>
                  <td className="border-b border-slate-100 px-2.5 py-2 text-xs text-slate-600"><span className="flex items-center gap-1"><FileSpreadsheet className="h-3 w-3 text-slate-400" />{job.filename}</span></td>
                  <td className="border-b border-slate-100 px-2.5 py-2"><StatusBadge status={job.status} /></td>
                  <td className="border-b border-slate-100 px-2.5 py-2 text-xs text-slate-600">{job.totalRows}</td>
                  <td className="border-b border-slate-100 px-2.5 py-2 text-xs text-emerald-600">{job.createdRows}</td>
                  <td className="border-b border-slate-100 px-2.5 py-2 text-xs text-blue-600">{job.updatedRows}</td>
                  <td className="border-b border-slate-100 px-2.5 py-2 text-xs text-slate-600">{job.skippedRows}</td>
                  <td className="border-b border-slate-100 px-2.5 py-2 text-xs text-red-600">{job.errorRows}</td>
                  <td className="border-b border-slate-100 px-2.5 py-2 text-xs text-slate-600">{job.createdBy?.email ?? "—"}</td>
                  <td className="border-b border-slate-100 px-2.5 py-2 text-xs text-slate-500">{new Date(job.createdAt).toLocaleString()}</td>
                </tr>
              ))}
              {(history.data?.data ?? []).length === 0 ? (
                <tr><td colSpan={10} className="px-3 py-6 text-center text-xs text-slate-500">No imports yet.</td></tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </SectionCard>
    </div>
  );
}

function Metric({ label, value, tone = "default" }: { label: string; value: number; tone?: "default" | "green" | "amber" | "red" }) {
  const color = {
    default: "text-slate-900",
    green: "text-emerald-600",
    amber: "text-amber-600",
    red: "text-red-600",
  }[tone];
  return (
    <div className="rounded-lg border border-slate-200 px-3 py-2">
      <p className="text-[10px] font-medium uppercase tracking-wide text-slate-400">{label}</p>
      <p className={`mt-0.5 text-lg font-semibold ${color}`}>{value}</p>
    </div>
  );
}
