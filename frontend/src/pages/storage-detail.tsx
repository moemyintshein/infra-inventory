import { useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip as ChartTooltip, XAxis, YAxis } from "recharts";
import { Database, HardDrive, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatBytes, formatDate, humanize } from "@/lib/utils";
import { formToPayload } from "@/lib/forms";
import { DetailGrid, DetailRow, PageHeader, ProgressBar, SectionCard, StatusBadge } from "@/components/shared/common";
import { LoadingState } from "@/components/shared/states";
import { Button, Checkbox, Field, Input } from "@/components/ui/primitives";
import { ConfirmDialog, Modal } from "@/components/ui/dialog";
import { NativeSelect } from "@/components/ui/select";

const GB = 1024 ** 3;
type AnyRecord = Record<string, unknown>;

interface StorageDetail {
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
  lastSyncAt: string | null;
  environment: { id: string; name: string } | null;
  location: { id: string; name: string } | null;
  pools: AnyRecord[];
  volumes: AnyRecord[];
  asset: { id: string; hostname: string } | null;
}

export function StorageDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { hasPermission } = useAuth();
  const [poolModal, setPoolModal] = useState(false);
  const [volumeModal, setVolumeModal] = useState(false);
  const [mappingVolumeId, setMappingVolumeId] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleteAssetToo, setDeleteAssetToo] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const system = useQuery({
    queryKey: ["storage-system", id],
    queryFn: () => api.get<{ data: StorageDetail }>(`/storage/systems/${id}`),
    enabled: Boolean(id),
  });

  const history = useQuery({
    queryKey: ["capacity-history", id],
    queryFn: () => api.get<{ data: Array<{ capturedAt: string; usedBytes: string; totalBytes: string; usagePercent: number }> }>("/dashboard/capacity-history", { entityType: "storage_system", entityId: id, days: 30 }),
    enabled: Boolean(id),
  });

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ["storage-system", id] });
    await queryClient.invalidateQueries({ queryKey: ["storage"] });
  };

  const removePool = useMutation({
    mutationFn: (poolId: string) => api.delete(`/storage/pools/${poolId}`),
    onSuccess: async () => { toast.success("Pool removed"); await refresh(); },
    onError: (error: Error) => toast.error(error.message),
  });

  const removeVolume = useMutation({
    mutationFn: (volumeId: string) => api.delete(`/storage/volumes/${volumeId}`),
    onSuccess: async () => { toast.success("Volume removed"); await refresh(); },
    onError: (error: Error) => toast.error(error.message),
  });

  const deleteSystem = useMutation({
    mutationFn: () => api.delete(`/storage/systems/${id}?deleteAsset=${deleteAssetToo}`),
    onSuccess: async () => {
      toast.success("Storage system removed");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["storage"] }),
        queryClient.invalidateQueries({ queryKey: ["assets"] }),
        queryClient.invalidateQueries({ queryKey: ["dashboard"] }),
      ]);
      navigate("/storage");
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const submit = async (event: React.FormEvent<HTMLFormElement>, endpoint: string, gbFields: string[]) => {
    event.preventDefault();
    setError(null);
    const payload = formToPayload(event.currentTarget);
    for (const field of gbFields) {
      if (payload[field] !== undefined) {
        payload[field.replace("Gb", "Bytes")] = Math.round(Number(payload[field]) * GB);
        delete payload[field];
      }
    }
    try {
      await api.post(endpoint, payload);
      await refresh();
      toast.success("Saved");
      setPoolModal(false);
      setVolumeModal(false);
      setMappingVolumeId(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Unable to save");
    }
  };

  if (system.isLoading) return <LoadingState label="Loading storage system…" />;
  if (system.isError || !system.data) return <div className="surface p-8 text-center text-sm text-slate-600">Storage system not found.</div>;

  const data = system.data.data;
  const physical = data.physicalTotalBytes || data.physicalUsedBytes;
  const chartData = (history.data?.data ?? []).map((point) => ({
    date: formatDate(point.capturedAt, "dd MMM"),
    used: Number(point.usedBytes) / GB,
    total: Number(point.totalBytes) / GB,
    percent: point.usagePercent,
  }));

  return (
    <div>
      <PageHeader
        title={data.name}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <StatusBadge status={data.healthStatus} />
            <span className="text-xs text-slate-500">{data.vendor}{data.model ? ` · ${data.model}` : ""}</span>
            {data.managementIp ? <span className="font-mono text-xs text-slate-500">{data.managementIp}</span> : null}
            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">{humanize(data.adapter)}</span>
          </span>
        }
        breadcrumbs={[{ label: "Storage", href: "/storage" }, { label: data.name }]}
        actions={
          <>
            {data.asset ? (
              <Button variant="outline" size="sm" onClick={() => navigate(`/assets/${data.asset!.id}`)}>
                <HardDrive className="h-3.5 w-3.5" /> Open asset
              </Button>
            ) : null}
            {hasPermission("storage:write") ? (
              <>
                <Button variant="outline" size="sm" onClick={() => setPoolModal(true)}><Plus className="h-3.5 w-3.5" /> Pool</Button>
                <Button variant="primary" size="sm" onClick={() => setVolumeModal(true)}><Plus className="h-3.5 w-3.5" /> Volume</Button>
              </>
            ) : null}
            {hasPermission("storage:delete") ? (
              <Button
                variant="ghost"
                size="icon-sm"
                className="text-red-600 hover:bg-red-50"
                aria-label="Remove storage system"
                onClick={() => { setDeleteAssetToo(true); setConfirmDelete(true); }}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            ) : null}
          </>
        }
      />

      <div className="grid gap-4 lg:grid-cols-3">
        <SectionCard title="Capacity overview" className="lg:col-span-2">
          <div className="grid gap-3 sm:grid-cols-3">
            <Metric label="Total capacity" value={formatBytes(data.totalBytes)} />
            <Metric label="Used" value={formatBytes(data.usedBytes)} />
            <Metric label="Free" value={formatBytes(data.freeBytes)} />
          </div>
          <div className="mt-4">
            <ProgressBar value={data.usagePercent} />
          </div>
          {physical ? (
            <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
              PowerProtect physical capacity: {formatBytes(data.physicalUsedBytes)} used of {formatBytes(data.physicalTotalBytes)}
            </div>
          ) : null}
          <div className="mt-4 h-52">
            {chartData.length === 0 ? (
              <p className="py-16 text-center text-xs text-slate-500">No capacity history recorded yet.</p>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#eef2f7" />
                  <XAxis dataKey="date" tick={{ fontSize: 11, fill: "#64748b" }} />
                  <YAxis tick={{ fontSize: 11, fill: "#64748b" }} unit=" GB" width={70} />
                  <ChartTooltip contentStyle={{ fontSize: 12, borderRadius: 8, borderColor: "#e2e8f0" }} />
                  <Line type="monotone" dataKey="used" stroke="#2563eb" strokeWidth={2} dot={false} name="Used (GB)" />
                  <Line type="monotone" dataKey="total" stroke="#cbd5e1" strokeWidth={1.5} strokeDasharray="4 4" dot={false} name="Total (GB)" />
                </LineChart>
              </ResponsiveContainer>
            )}
          </div>
        </SectionCard>

        <SectionCard title="System information" contentClassName="px-4 py-2">
          <DetailGrid>
            <DetailRow label="Vendor" value={data.vendor} />
            <DetailRow label="Model" value={data.model ?? "—"} />
            <DetailRow label="Serial" value={<span className="font-mono text-xs">{data.serialNumber ?? "—"}</span>} />
            <DetailRow label="Firmware" value={data.firmwareVersion ?? "—"} />
            <DetailRow label="Management IP" value={<span className="font-mono text-xs">{data.managementIp ?? "—"}</span>} />
            <DetailRow label="Environment" value={data.environment?.name ?? "—"} />
            <DetailRow label="Location" value={data.location?.name ?? "—"} />
            <DetailRow label="Last sync" value={data.lastSyncAt ? formatDate(data.lastSyncAt, "dd MMM yyyy, HH:mm") : "Never"} />
            <DetailRow label="Health" value={<StatusBadge status={data.healthStatus} />} />
          </DetailGrid>
          {data.description ? <p className="mt-2 border-t border-slate-100 pt-2 text-xs leading-5 text-slate-600">{data.description}</p> : null}
        </SectionCard>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <SectionCard title="Pools" description={`${data.pools.length} pool(s)`}>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[520px] text-sm">
              <thead>
                <tr className="table-header">
                  {["Pool", "Type", "Capacity", "Utilisation", "Health", ""].map((header) => (
                    <th key={header} className="px-2 py-2 font-semibold">{header}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.pools.map((pool) => (
                  <tr key={String(pool.id)}>
                    <td className="border-b border-slate-100 px-2 py-2 text-xs font-medium text-slate-800">{String(pool.name)}</td>
                    <td className="border-b border-slate-100 px-2 py-2 text-xs text-slate-600">{String(pool.poolType ?? "—")}</td>
                    <td className="border-b border-slate-100 px-2 py-2 text-xs text-slate-600">
                      {formatBytes(pool.usedBytes as string)} / {formatBytes(pool.totalBytes as string)}
                    </td>
                    <td className="w-40 border-b border-slate-100 px-2 py-2">
                      <ProgressBar value={Number(pool.usagePercent ?? 0)} />
                    </td>
                    <td className="border-b border-slate-100 px-2 py-2"><StatusBadge status={String(pool.healthStatus)} /></td>
                    <td className="border-b border-slate-100 px-2 py-2 text-right">
                      {hasPermission("storage:delete") ? (
                        <Button variant="ghost" size="icon-sm" onClick={() => removePool.mutate(String(pool.id))} aria-label="Remove pool">
                          <Trash2 className="h-3.5 w-3.5 text-slate-400" />
                        </Button>
                      ) : null}
                    </td>
                  </tr>
                ))}
                {data.pools.length === 0 ? (
                  <tr><td colSpan={6} className="px-3 py-6 text-center text-xs text-slate-500">No pools recorded.</td></tr>
                ) : null}
              </tbody>
            </table>
          </div>
        </SectionCard>

        <SectionCard title="Volumes and LUNs" description={`${data.volumes.length} volume(s)`}>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[620px] text-sm">
              <thead>
                <tr className="table-header">
                  {["Volume", "Capacity", "LUN", "Provisioning", "Mappings", ""].map((header) => (
                    <th key={header} className="px-2 py-2 font-semibold">{header}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.volumes.map((volume) => (
                  <tr key={String(volume.id)}>
                    <td className="border-b border-slate-100 px-2 py-2">
                      <p className="text-xs font-medium text-slate-800">{String(volume.name)}</p>
                      <p className="text-[10px] text-slate-400">{String((volume.storagePool as AnyRecord | null)?.name ?? "")}</p>
                    </td>
                    <td className="border-b border-slate-100 px-2 py-2 text-xs text-slate-600">{formatBytes(volume.capacityBytes as string)}</td>
                    <td className="border-b border-slate-100 px-2 py-2 text-xs text-slate-600">{String(volume.lunId ?? "—")}</td>
                    <td className="border-b border-slate-100 px-2 py-2 text-xs text-slate-600">{String(volume.provisioningType ?? "—")}</td>
                    <td className="border-b border-slate-100 px-2 py-2 text-xs text-slate-600">
                      {((volume.mappings as AnyRecord[] | undefined) ?? []).map((mapping) => String(mapping.hostName)).join(", ") || "—"}
                    </td>
                    <td className="border-b border-slate-100 px-2 py-2 text-right">
                      <div className="flex items-center justify-end gap-1">
                        {hasPermission("storage:write") ? (
                          <Button variant="ghost" size="icon-sm" onClick={() => setMappingVolumeId(String(volume.id))} aria-label="Add mapping">
                            <Plus className="h-3.5 w-3.5 text-slate-400" />
                          </Button>
                        ) : null}
                        {hasPermission("storage:delete") ? (
                          <Button variant="ghost" size="icon-sm" onClick={() => removeVolume.mutate(String(volume.id))} aria-label="Remove volume">
                            <Trash2 className="h-3.5 w-3.5 text-slate-400" />
                          </Button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
                {data.volumes.length === 0 ? (
                  <tr><td colSpan={6} className="px-3 py-6 text-center text-xs text-slate-500">No volumes recorded.</td></tr>
                ) : null}
              </tbody>
            </table>
          </div>
        </SectionCard>
      </div>

      <Modal open={poolModal} onOpenChange={setPoolModal} title="New pool" footer={<><Button variant="outline" onClick={() => setPoolModal(false)}>Cancel</Button><Button variant="primary" type="submit" form="pool-form">Create pool</Button></>}>
        <form id="pool-form" onSubmit={(event) => void submit(event, "/storage/pools", ["totalGb", "usedGb"])} className="space-y-3">
          {error ? <p className="rounded bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p> : null}
          <input type="hidden" name="storageSystemId" value={data.id} />
          <Field label="Pool name" required><Input name="name" required /></Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Pool type"><Input name="poolType" placeholder="Dynamic" /></Field>
            <Field label="Health"><NativeSelect name="healthStatus" defaultValue="unknown">{["healthy", "warning", "critical", "unknown"].map((value) => <option key={value} value={value}>{humanize(value)}</option>)}</NativeSelect></Field>
            <Field label="Total (GB)"><Input name="totalGb" type="number" min={0} /></Field>
            <Field label="Used (GB)"><Input name="usedGb" type="number" min={0} /></Field>
          </div>
        </form>
      </Modal>

      <Modal open={volumeModal} onOpenChange={setVolumeModal} title="New volume" footer={<><Button variant="outline" onClick={() => setVolumeModal(false)}>Cancel</Button><Button variant="primary" type="submit" form="volume-form">Create volume</Button></>}>
        <form id="volume-form" onSubmit={(event) => void submit(event, "/storage/volumes", ["capacityGb", "usedGb"])} className="space-y-3">
          {error ? <p className="rounded bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p> : null}
          <input type="hidden" name="storageSystemId" value={data.id} />
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Volume name" required><Input name="name" required /></Field>
            <Field label="Pool">
              <NativeSelect name="storagePoolId" defaultValue="">
                <option value="">Unassigned</option>
                {data.pools.map((pool) => <option key={String(pool.id)} value={String(pool.id)}>{String(pool.name)}</option>)}
              </NativeSelect>
            </Field>
            <Field label="Capacity (GB)"><Input name="capacityGb" type="number" min={0} /></Field>
            <Field label="Used (GB)"><Input name="usedGb" type="number" min={0} /></Field>
            <Field label="LUN ID"><Input name="lunId" /></Field>
            <Field label="Provisioning"><Input name="provisioningType" placeholder="thin" /></Field>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(mappingVolumeId)} onOpenChange={(open) => !open && setMappingVolumeId(null)} title="Add host mapping" footer={<><Button variant="outline" onClick={() => setMappingVolumeId(null)}>Cancel</Button><Button variant="primary" type="submit" form="mapping-form">Add mapping</Button></>}>
        <form id="mapping-form" onSubmit={(event) => void submit(event, "/storage/mappings", [])} className="space-y-3">
          {error ? <p className="rounded bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p> : null}
          <input type="hidden" name="volumeId" value={mappingVolumeId ?? ""} />
          <Field label="Host name" required><Input name="hostName" required placeholder="esxi-01.example.com" /></Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Protocol"><Input name="protocol" placeholder="FC" /></Field>
            <Field label="LUN ID"><Input name="lunId" /></Field>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={(open) => { if (!open) { setConfirmDelete(false); setDeleteAssetToo(true); } }}
        title="Remove this storage system?"
        description={`${data.name} will be hidden from the storage inventory. Pools and volume records are retained for audit.`}
        confirmLabel="Remove"
        destructive
        loading={deleteSystem.isPending}
        onConfirm={() => deleteSystem.mutate()}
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

      <p className="mt-4 flex items-center gap-1.5 text-[11px] text-slate-400">
        <Database className="h-3 w-3" /> Capacity snapshots are recorded automatically when capacity values change.
      </p>
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-slate-200 px-3 py-2">
      <p className="text-[10px] font-medium uppercase tracking-wide text-slate-400">{label}</p>
      <p className="mt-0.5 text-lg font-semibold text-slate-900">{value}</p>
    </div>
  );
}
