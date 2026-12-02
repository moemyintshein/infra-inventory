import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, ChevronRight } from "lucide-react";
import { api, type ListResponse } from "@/lib/api";
import { formatDateTime, humanize } from "@/lib/utils";
import { DataTable, TableFooter, type Column } from "@/components/shared/table";
import { FilterBar, SearchInput } from "@/components/shared/common";
import { Button, Input } from "@/components/ui/primitives";
import type { AuditLogRow } from "@/lib/types";

export function AuditTab() {
  const [q, setQ] = useState("");
  const [entityType, setEntityType] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(1);
  const [expanded, setExpanded] = useState<string | null>(null);

  const logs = useQuery({
    queryKey: ["audit-logs", q, entityType, from, to, page],
    queryFn: () =>
      api.get<ListResponse<AuditLogRow>>("/audit-logs", {
        page,
        pageSize: 50,
        q: q || undefined,
        entityType: entityType || undefined,
        from: from ? new Date(from).toISOString() : undefined,
        to: to ? new Date(`${to}T23:59:59`).toISOString() : undefined,
      }),
  });

  const columns: Array<Column<AuditLogRow>> = [
    {
      key: "action",
      header: "Action",
      render: (row) => (
        <button type="button" className="flex items-center gap-1 text-left text-xs font-medium text-slate-800" onClick={() => setExpanded(expanded === row.id ? null : row.id)}>
          {expanded === row.id ? <ChevronDown className="h-3 w-3 text-slate-400" /> : <ChevronRight className="h-3 w-3 text-slate-400" />}
          {humanize(row.action.replace(/\./g, "_"))}
        </button>
      ),
    },
    { key: "entityType", header: "Entity", render: (row) => <span className="text-xs text-slate-600">{humanize(row.entityType)}</span> },
    { key: "entityId", header: "Entity ID", render: (row) => <span className="font-mono text-[10px] text-slate-400">{row.entityId ? row.entityId.slice(0, 8) : "—"}</span> },
    { key: "actor", header: "Actor", render: (row) => <span className="text-xs text-slate-600">{row.actorEmail ?? row.actor?.email ?? "system"}</span> },
    { key: "ipAddress", header: "IP", render: (row) => <span className="font-mono text-[10px] text-slate-500">{row.ipAddress ?? "—"}</span> },
    { key: "createdAt", header: "When", render: (row) => <span className="text-xs text-slate-500">{formatDateTime(row.createdAt)}</span> },
  ];

  return (
    <div>
      <FilterBar className="mb-3">
        <SearchInput value={q} onChange={(value) => { setQ(value); setPage(1); }} placeholder="Search action, actor or entity…" className="w-full sm:w-64" />
        <Input value={entityType} onChange={(event) => { setEntityType(event.target.value); setPage(1); }} placeholder="Entity type (asset, user…)" className="h-8 w-48 text-xs" />
        <Input type="date" value={from} onChange={(event) => { setFrom(event.target.value); setPage(1); }} className="h-8 w-36 text-xs" />
        <Input type="date" value={to} onChange={(event) => { setTo(event.target.value); setPage(1); }} className="h-8 w-36 text-xs" />
      </FilterBar>

      <DataTable
        columns={columns}
        rows={logs.data?.data ?? []}
        getRowId={(row) => row.id}
        loading={logs.isLoading}
        error={logs.error as Error | null}
        onRetry={() => void logs.refetch()}
        emptyTitle="No audit entries"
        emptyDescription="Security and inventory changes appear here as they happen."
        footer={logs.data?.meta ? <TableFooter page={logs.data.meta.page} pageSize={logs.data.meta.pageSize} total={logs.data.meta.total} totalPages={logs.data.meta.totalPages} onPageChange={setPage} /> : null}
      />

      {expanded ? (
        <div className="mt-2 rounded-lg border border-slate-200 bg-slate-900 p-3">
          <div className="mb-1 flex items-center justify-between">
            <p className="text-[11px] font-medium text-slate-300">Change payload</p>
            <Button variant="ghost" size="xs" className="text-slate-300 hover:bg-slate-800 hover:text-white" onClick={() => setExpanded(null)}>Close</Button>
          </div>
          <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words font-mono text-[10px] leading-4 text-slate-200">
            {JSON.stringify(logs.data?.data.find((row) => row.id === expanded)?.changes ?? {}, null, 2)}
          </pre>
        </div>
      ) : null}
    </div>
  );
}
