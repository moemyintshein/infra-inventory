import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { BarChart3, Table2 } from "lucide-react";
import { api } from "@/lib/api";
import { PageHeader, SectionCard } from "@/components/shared/common";
import { ExportMenu } from "@/components/shared/export-menu";
import { LoadingState, ErrorState } from "@/components/shared/states";
import { cn } from "@/lib/utils";

interface ReportDefinition {
  key: string;
  name: string;
  description: string;
  columns: Array<{ key: string; label: string }>;
}

interface ReportResult {
  key: string;
  name: string;
  description: string;
  columns: Array<{ key: string; label: string }>;
  rows: Array<Record<string, unknown>>;
  rowCount: number;
}

export function ReportsPage() {
  const [selected, setSelected] = useState<string | null>(null);

  const reports = useQuery({
    queryKey: ["reports"],
    queryFn: () => api.get<{ data: ReportDefinition[] }>("/reports"),
  });

  const activeKey = selected ?? reports.data?.data[0]?.key ?? null;

  const result = useQuery({
    queryKey: ["report", activeKey],
    queryFn: () => api.get<{ data: ReportResult }>(`/reports/${activeKey}`),
    enabled: Boolean(activeKey),
  });

  return (
    <div>
      <PageHeader
        title="Reports"
        description="Operational and inventory reports generated directly from the CMDB, exportable as CSV or XLSX."
        breadcrumbs={[{ label: "Operations" }, { label: "Reports" }]}
        actions={
          activeKey ? <ExportMenu path={`/reports/${activeKey}/export`} label="Export report" /> : null
        }
      />

      <div className="grid gap-4 lg:grid-cols-[300px_1fr]">
        <div className="surface overflow-hidden">
          <div className="border-b border-slate-100 px-3 py-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Available reports</p>
          </div>
          <ul className="max-h-[70vh] divide-y divide-slate-50 overflow-y-auto">
            {(reports.data?.data ?? []).map((report) => (
              <li key={report.key}>
                <button
                  type="button"
                  onClick={() => setSelected(report.key)}
                  className={cn(
                    "w-full px-3 py-2.5 text-left transition-colors hover:bg-slate-50",
                    activeKey === report.key && "bg-brand-50/60",
                  )}
                >
                  <p className={cn("text-xs font-medium", activeKey === report.key ? "text-brand-700" : "text-slate-800")}>{report.name}</p>
                  <p className="mt-0.5 line-clamp-2 text-[11px] text-slate-500">{report.description}</p>
                </button>
              </li>
            ))}
            {reports.isLoading ? <li className="px-3 py-6 text-center text-xs text-slate-500">Loading reports…</li> : null}
          </ul>
        </div>

        <SectionCard
          title={result.data?.data.name ?? "Report preview"}
          description={result.data?.data.description ?? "Select a report to preview its data"}
          actions={
            result.data ? (
              <span className="flex items-center gap-1 text-[11px] text-slate-400">
                <Table2 className="h-3 w-3" /> {result.data.data.rowCount} row(s)
              </span>
            ) : null
          }
          contentClassName="p-0"
        >
          {result.isLoading ? (
            <LoadingState label="Running report…" />
          ) : result.isError ? (
            <ErrorState error={result.error as Error} onRetry={() => void result.refetch()} />
          ) : (
            <div className="max-h-[70vh] overflow-auto">
              <table className="w-full min-w-[800px] border-collapse text-sm">
                <thead className="sticky top-0 z-10">
                  <tr className="table-header">
                    {(result.data?.data.columns ?? []).map((column) => (
                      <th key={column.key} className="whitespace-nowrap px-3 py-2 font-semibold">{column.label}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {(result.data?.data.rows ?? []).slice(0, 500).map((row, index) => (
                    <tr key={index} className="hover:bg-slate-50/70">
                      {(result.data?.data.columns ?? []).map((column) => (
                        <td key={column.key} className="whitespace-nowrap border-b border-slate-100 px-3 py-2 text-xs text-slate-700">
                          {row[column.key] === null || row[column.key] === undefined ? "—" : String(row[column.key])}
                        </td>
                      ))}
                    </tr>
                  ))}
                  {(result.data?.data.rows ?? []).length === 0 ? (
                    <tr><td colSpan={result.data?.data.columns.length ?? 1} className="px-3 py-8 text-center text-xs text-slate-500">No rows returned.</td></tr>
                  ) : null}
                </tbody>
              </table>
            </div>
          )}
          {result.data && result.data.data.rowCount > 500 ? (
            <p className="border-t border-slate-100 px-3 py-2 text-[11px] text-slate-400">
              Showing the first 500 rows. Export the report to access all {result.data.data.rowCount} rows.
            </p>
          ) : null}
        </SectionCard>
      </div>

      <p className="mt-4 flex items-center gap-1.5 text-[11px] text-slate-400">
        <BarChart3 className="h-3 w-3" /> Reports respect soft-deletion rules and current database state.
      </p>
    </div>
  );
}
