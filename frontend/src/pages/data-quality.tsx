import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, Copy, ListChecks } from "lucide-react";
import { api, type ListResponse } from "@/lib/api";
import { formatDate, formatDateTime, humanize } from "@/lib/utils";
import { PageHeader, SectionCard, StatusBadge } from "@/components/shared/common";
import { LoadingState } from "@/components/shared/states";
import { TableFooter } from "@/components/shared/table";
import type { AssetRow } from "@/lib/types";

interface IssueSummary {
  key: string;
  label: string;
  description: string;
  severity: "info" | "warning" | "critical";
  count: number;
}

interface Summary {
  totalAssets: number;
  duplicateGroups: number;
  issues: IssueSummary[];
}

interface DuplicateGroup {
  field: string;
  value: string;
  assets: Array<{ id: string; hostname: string; assetTag: string | null; serialNumber: string | null; status: string; ownerName: string | null; assetType?: { name: string } | null }>;
}

const SEVERITY_STYLES: Record<string, string> = {
  info: "border-slate-200 bg-white text-slate-700",
  warning: "border-amber-200 bg-amber-50/60 text-amber-800",
  critical: "border-red-200 bg-red-50/60 text-red-800",
};

export function DataQualityPage() {
  const [selected, setSelected] = useState("missing_owner");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const duplicateView = selected === "duplicates";

  const summary = useQuery({
    queryKey: ["data-quality", "summary"],
    queryFn: () => api.get<{ data: Summary }>("/data-quality/summary"),
  });

  const issues = useQuery({
    queryKey: ["data-quality", "issues", selected, page, pageSize],
    queryFn: () => api.get<ListResponse<AssetRow>>(`/data-quality/issues/${selected}`, { page, pageSize }),
    enabled: !duplicateView,
  });

  const duplicates = useQuery({
    queryKey: ["data-quality", "duplicates", page, pageSize],
    queryFn: () => api.get<ListResponse<DuplicateGroup>>("/data-quality/duplicates", { page, pageSize }),
    enabled: duplicateView,
  });

  const current = useMemo(
    () => summary.data?.data.issues.find((issue) => issue.key === selected),
    [summary.data, selected],
  );
  const totalIssues = summary.data?.data.issues.reduce((sum, issue) => sum + issue.count, 0) ?? 0;
  const data = summary.data?.data;
  const meta = duplicateView ? duplicates.data?.meta : issues.data?.meta;

  if (summary.isLoading) return <LoadingState label="Loading data quality…" />;

  return (
    <div>
      <PageHeader
        title="Data quality centre"
        description="Find incomplete, expiring and duplicated CMDB records before they undermine reporting and discovery."
        breadcrumbs={[{ label: "Operations" }, { label: "Data quality" }]}
        meta={
          <>
            <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">{data?.totalAssets ?? 0} active assets</span>
            <span className={`rounded px-2 py-0.5 text-[11px] font-medium ${totalIssues > 0 ? "bg-amber-100 text-amber-800" : "bg-emerald-100 text-emerald-800"}`}>
              {totalIssues} open issue(s)
            </span>
          </>
        }
      />

      <div className="mb-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
        {(data?.issues ?? []).map((issue) => (
          <button
            key={issue.key}
            type="button"
            onClick={() => {
              setSelected(issue.key);
              setPage(1);
            }}
            className={`rounded-xl border p-3 text-left transition-shadow hover:shadow-sm ${SEVERITY_STYLES[issue.severity]} ${selected === issue.key ? "ring-2 ring-brand-500/40" : ""}`}
          >
            <div className="flex items-start justify-between gap-2">
              <p className="text-xs font-semibold">{issue.label}</p>
              <span className="text-lg font-semibold tabular-nums">{issue.count}</span>
            </div>
            <p className="mt-1 line-clamp-2 text-[11px] opacity-75">{issue.description}</p>
          </button>
        ))}
        <button
          type="button"
          onClick={() => {
            setSelected("duplicates");
            setPage(1);
          }}
          className={`rounded-xl border border-slate-200 bg-white p-3 text-left text-slate-700 transition-shadow hover:shadow-sm ${duplicateView ? "ring-2 ring-brand-500/40" : ""}`}
        >
          <div className="flex items-start justify-between gap-2">
            <p className="text-xs font-semibold">Duplicate candidates</p>
            <span className="text-lg font-semibold tabular-nums">{data?.duplicateGroups ?? 0}</span>
          </div>
          <p className="mt-1 text-[11px] opacity-75">Assets sharing a serial number or asset tag.</p>
        </button>
      </div>

      {duplicateView ? (
        <SectionCard title="Duplicate candidates" description="Review each group before merging or correcting identifiers.">
          {(duplicates.data?.data ?? []).length === 0 ? (
            <div className="py-10 text-center">
              <CheckCircle2 className="mx-auto mb-2 h-6 w-6 text-emerald-400" />
              <p className="text-xs text-slate-500">No duplicate serial numbers or asset tags found.</p>
            </div>
          ) : (
            <div className="space-y-3">
              {(duplicates.data?.data ?? []).map((group) => (
                <div key={`${group.field}:${group.value}`} className="rounded-lg border border-slate-200">
                  <div className="flex items-center justify-between gap-3 border-b border-slate-100 bg-slate-50/60 px-3 py-2">
                    <p className="text-xs font-medium text-slate-700">
                      <Copy className="mr-1 inline h-3 w-3 text-slate-400" />
                      {humanize(group.field)}: <span className="font-mono">{group.value}</span>
                    </p>
                    <span className="text-[11px] text-slate-500">{group.assets.length} assets</span>
                  </div>
                  <ul className="divide-y divide-slate-100">
                    {group.assets.map((asset) => (
                      <li key={asset.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                        <Link to={`/assets/${asset.id}`} className="text-xs font-medium text-brand-600 hover:underline">
                          {asset.hostname}
                        </Link>
                        <span className="text-[11px] text-slate-500">
                          {asset.assetType?.name ?? "—"} · {asset.ownerName ?? "No owner"} · {humanize(asset.status)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}
          {duplicates.data?.meta ? (
            <TableFooter
              page={duplicates.data.meta.page}
              pageSize={duplicates.data.meta.pageSize}
              total={duplicates.data.meta.total}
              totalPages={duplicates.data.meta.totalPages}
              onPageChange={setPage}
              onPageSizeChange={(size) => { setPageSize(size); setPage(1); }}
            />
          ) : null}
        </SectionCard>
      ) : (
        <SectionCard
          title={current?.label ?? "Issues"}
          description={current?.description ?? "Select an issue to review affected assets."}
          actions={<span className="text-[11px] text-slate-500">{meta?.total ?? 0} record(s)</span>}
        >
          {(issues.data?.data ?? []).length === 0 ? (
            <div className="py-10 text-center">
              <CheckCircle2 className="mx-auto mb-2 h-6 w-6 text-emerald-400" />
              <p className="text-xs text-slate-500">No assets match this check.</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-sm">
                <thead>
                  <tr className="table-header">
                    <th className="px-2.5 py-2 text-left font-semibold">Asset</th>
                    <th className="px-2.5 py-2 text-left font-semibold">Type</th>
                    <th className="px-2.5 py-2 text-left font-semibold">Owner</th>
                    <th className="px-2.5 py-2 text-left font-semibold">Status</th>
                    <th className="px-2.5 py-2 text-left font-semibold">Relevant date</th>
                    <th className="px-2.5 py-2 text-left font-semibold">Updated</th>
                  </tr>
                </thead>
                <tbody>
                  {(issues.data?.data ?? []).map((asset) => {
                    const record = asset as AssetRow & { warrantyEnd?: string | null; supportExpiry?: string | null; licenseExpiry?: string | null; endOfLife?: string | null; lastDiscoveredAt?: string | null };
                    return (
                      <tr key={asset.id}>
                        <td className="border-b border-slate-100 px-2.5 py-2">
                          <Link to={`/assets/${asset.id}`} className="text-xs font-medium text-brand-600 hover:underline">{asset.hostname}</Link>
                          <p className="font-mono text-[10px] text-slate-400">{asset.assetTag ?? asset.serialNumber ?? "—"}</p>
                        </td>
                        <td className="border-b border-slate-100 px-2.5 py-2 text-xs text-slate-600">{asset.assetType?.name ?? "—"}</td>
                        <td className="border-b border-slate-100 px-2.5 py-2 text-xs text-slate-600">{asset.ownerName ?? <span className="text-amber-600">Missing</span>}</td>
                        <td className="border-b border-slate-100 px-2.5 py-2"><StatusBadge status={asset.status} /></td>
                        <td className="border-b border-slate-100 px-2.5 py-2 text-xs text-slate-500">
                          {record.warrantyEnd ? formatDate(record.warrantyEnd)
                            : record.supportExpiry ? formatDate(record.supportExpiry)
                              : record.licenseExpiry ? formatDate(record.licenseExpiry)
                                : record.endOfLife ? formatDate(record.endOfLife)
                                  : record.lastDiscoveredAt ? formatDate(record.lastDiscoveredAt)
                                    : "—"}
                        </td>
                        <td className="border-b border-slate-100 px-2.5 py-2 text-xs text-slate-500">{formatDateTime(asset.updatedAt)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {issues.data?.meta ? (
            <TableFooter
              page={issues.data.meta.page}
              pageSize={issues.data.meta.pageSize}
              total={issues.data.meta.total}
              totalPages={issues.data.meta.totalPages}
              onPageChange={setPage}
              onPageSizeChange={(size) => { setPageSize(size); setPage(1); }}
            />
          ) : null}
        </SectionCard>
      )}

      <p className="mt-3 flex items-center gap-1.5 text-[11px] text-slate-400">
        {totalIssues === 0 ? <CheckCircle2 className="h-3 w-3 text-emerald-500" /> : <AlertTriangle className="h-3 w-3 text-amber-500" />}
        Checks run against active assets. Archived and deleted records are excluded.
        <ListChecks className="ml-2 h-3 w-3" /> Use the asset detail page to fix each record.
      </p>
    </div>
  );
}
