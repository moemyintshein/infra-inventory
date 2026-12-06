import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArchiveX, RefreshCw, ShieldAlert, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { formatDateTime, humanize } from "@/lib/utils";
import { SectionCard, StatCard, StatusBadge } from "@/components/shared/common";
import { DataTable, type Column } from "@/components/shared/table";
import { Button, Input, Label, Switch } from "@/components/ui/primitives";
import { Modal } from "@/components/ui/dialog";

interface RetentionSample {
  id: string;
  hostname: string;
  assetTag: string | null;
  status: string;
  archivedAt: string | null;
  deletedAt: string | null;
  assetType: string;
}

interface RetentionPreview {
  cutoff: string;
  retentionDays: number;
  includeArchived: boolean;
  total: number;
  byStatus: Array<{ status: string; count: number }>;
  byType: Array<{ assetTypeId: string; assetType: string; count: number }>;
  sample: RetentionSample[];
}

interface PurgeResult {
  cutoff: string;
  retentionDays: number;
  includeArchived: boolean;
  dryRun: boolean;
  purged: number;
  skipped: number;
  errors: Array<{ assetId: string; message: string }>;
}

export function RetentionTab() {
  const queryClient = useQueryClient();
  const [includeArchived, setIncludeArchived] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmation, setConfirmation] = useState("");

  const preview = useQuery({
    queryKey: ["retention-preview", includeArchived],
    queryFn: () =>
      api.get<{ data: RetentionPreview }>("/retention/preview", {
        includeArchived: String(includeArchived),
      }),
  });

  const purge = useMutation({
    mutationFn: (dryRun: boolean) =>
      api.post<{ data: PurgeResult }>("/retention/purge", {
        dryRun,
        includeArchived,
        confirm: dryRun ? undefined : confirmation,
        limit: 100,
      }),
    onSuccess: async (response) => {
      const result = response.data;
      if (result.dryRun) {
        toast.success(`Dry run: ${result.skipped} asset(s) would be purged`);
      } else {
        toast.success(`${result.purged} asset(s) permanently purged`);
        setConfirmOpen(false);
        setConfirmation("");
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["retention-preview"] }),
        queryClient.invalidateQueries({ queryKey: ["assets"] }),
        queryClient.invalidateQueries({ queryKey: ["dashboard"] }),
      ]);
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const data = preview.data?.data;
  const statusCounts = useMemo(
    () => (data?.byStatus ?? []).map((row) => `${humanize(row.status)}: ${row.count}`).join(" · "),
    [data],
  );

  const columns: Array<Column<RetentionSample>> = [
    {
      key: "hostname",
      header: "Asset",
      render: (row) => (
        <div className="min-w-0">
          <p className="truncate text-xs font-medium text-slate-800">{row.hostname}</p>
          <p className="truncate text-[11px] text-slate-400">{row.assetTag ?? "No asset tag"} · {row.assetType}</p>
        </div>
      ),
    },
    { key: "status", header: "Status", render: (row) => <StatusBadge status={row.status} /> },
    {
      key: "archivedAt",
      header: "Archived",
      render: (row) => <span className="text-xs text-slate-500">{row.archivedAt ? formatDateTime(row.archivedAt) : "—"}</span>,
    },
    {
      key: "deletedAt",
      header: "Deleted",
      render: (row) => <span className="text-xs text-slate-500">{row.deletedAt ? formatDateTime(row.deletedAt) : "—"}</span>,
    },
  ];

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <StatCard
          label="Purge candidates"
          value={preview.isLoading ? "…" : (data?.total ?? 0).toLocaleString()}
          icon={Trash2}
          hint={`Older than ${data?.retentionDays ?? 365} days`}
          tone={data?.total ? "amber" : "green"}
        />
        <StatCard
          label="Retention cutoff"
          value={data ? new Date(data.cutoff).toLocaleDateString() : "…"}
          icon={ArchiveX}
          hint="Assets archived or deleted before this date are eligible"
        />
        <StatCard
          label="Scheduled purge"
          value="Opt-in"
          icon={ShieldAlert}
          hint="Enable the daily job in Settings; it only purges soft-deleted assets"
        />
      </div>

      <SectionCard
        title="Retention preview"
        description="Permanently deleting an asset also removes its maintenance, relationships and discoverable records. Preview before purging."
        actions={
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-xs text-slate-600">
              <Switch checked={includeArchived} onCheckedChange={setIncludeArchived} />
              Include archived (not deleted)
            </label>
            <Button variant="outline" size="sm" loading={preview.isFetching} onClick={() => void preview.refetch()}>
              <RefreshCw className="h-3.5 w-3.5" /> Refresh
            </Button>
          </div>
        }
        footer={
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-[11px] text-slate-500">{statusCounts || "No eligible assets."}</p>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" loading={purge.isPending} disabled={!data?.total} onClick={() => purge.mutate(true)}>
                Dry run
              </Button>
              <Button
                variant="danger"
                size="sm"
                disabled={!data?.total || purge.isPending}
                onClick={() => {
                  setConfirmation("");
                  setConfirmOpen(true);
                }}
              >
                <Trash2 className="h-3.5 w-3.5" /> Purge permanently
              </Button>
            </div>
          </div>
        }
      >
        <DataTable
          columns={columns}
          rows={data?.sample ?? []}
          getRowId={(row) => row.id}
          loading={preview.isLoading}
          error={preview.error as Error | null}
          onRetry={() => void preview.refetch()}
          emptyTitle="No assets are eligible for retention"
          emptyDescription="Assets appear here once they have been archived or deleted longer than the retention window."
          minWidth="640px"
        />
        {data && data.total > data.sample.length ? (
          <p className="mt-2 text-[11px] text-slate-400">Showing {data.sample.length} of {data.total} eligible assets. Purges run in batches of 100.</p>
        ) : null}
      </SectionCard>

      <Modal
        open={confirmOpen}
        onOpenChange={(open) => {
          setConfirmOpen(open);
          if (!open) setConfirmation("");
        }}
        title="Permanently purge assets?"
        description="This cannot be undone. Files attached to these assets are removed and an audit entry is written for every record."
        size="sm"
        footer={
          <>
            <Button variant="outline" size="sm" onClick={() => setConfirmOpen(false)} disabled={purge.isPending}>
              Cancel
            </Button>
            <Button
              variant="danger"
              size="sm"
              loading={purge.isPending}
              disabled={confirmation !== "PURGE"}
              onClick={() => purge.mutate(false)}
            >
              Purge {data?.total ?? 0} asset(s)
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
            {data?.total ?? 0} asset(s) are older than {data?.retentionDays ?? 365} days
            {includeArchived ? ", including archived assets that are not deleted" : " and are soft-deleted"}.
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="retention-confirm">Type PURGE to confirm</Label>
            <Input
              id="retention-confirm"
              value={confirmation}
              onChange={(event) => setConfirmation(event.target.value.toUpperCase())}
              placeholder="PURGE"
              autoComplete="off"
              className="font-mono"
            />
          </div>
        </div>
      </Modal>
    </div>
  );
}
