import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip as ChartTooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  Activity,
  AppWindow,
  Boxes,
  Database,
  HardDrive,
  Layers,
  Monitor,
  Network,
  Radar,
  Server,
  ShieldAlert,
  Wrench,
} from "lucide-react";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatBytes, formatDate, formatDateTime, humanize, relativeTime } from "@/lib/utils";
import {
  ChartCard,
  FilterBar,
  PageHeader,
  ProgressBar,
  SectionCard,
  StatCard,
  StatusBadge,
} from "@/components/shared/common";
import { ErrorState, LoadingState } from "@/components/shared/states";
import { FilterSelect } from "@/components/ui/select";
import { Button } from "@/components/ui/primitives";
import type { ReferenceItem } from "@/lib/types";

interface DashboardResponse {
  data: {
    summary: {
      totalAssets: number;
      physicalServers: number;
      virtualMachines: number;
      vmwareHosts: number;
      storageSystems: number;
      networkDevices: number;
      applications: number;
      activeServices: number;
      archivedAssets: number;
      kubernetesClusters: number;
      kubernetesNodes: number;
      kubernetesPods: number;
    };
    charts: {
      byEnvironment: Array<{ key: string; name: string; color: string; value: number }>;
      byType: Array<{ key: string; name: string; category: string; value: number }>;
      byOperatingSystem: Array<{ key: string; name: string; family: string; value: number }>;
      distribution: Array<{ key: string; name: string; value: number }>;
      storage: {
        systems: Array<{ id: string; name: string; vendor: string; totalBytes: string; usedBytes: string; freeBytes: string; usagePercent: number; healthStatus: string }>;
        totalBytes: string;
        usedBytes: string;
        freeBytes: string;
        usagePercent: number;
      };
      discovery: Array<{ key: string; name: string; value: number }>;
    };
    recent: {
      recentAssets: Array<{ id: string; hostname: string; displayName: string | null; status: string; createdAt: string; assetType: { name: string; category: string } }>;
      recentlyUpdated: Array<{ id: string; hostname: string; displayName: string | null; status: string; updatedAt: string; assetType: { name: string; category: string } }>;
      recentJobs: Array<{ id: string; source: string; status: string; mode: string; createdAt: string; finishedAt: string | null; createdCount: number; updatedCount: number; errorCount: number; integration: { id: string; name: string; type: string } | null }>;
      attention: Array<{ id: string; hostname: string; displayName: string | null; status: string; ownerName: string | null; lastDiscoveredAt: string | null; source: string; assetType: { name: string; category: string } }>;
      upcomingMaintenance: Array<{ id: string; title: string; startTime: string; type: string; result: string; asset: { id: string; hostname: string; displayName: string | null } }>;
      recentAudit: Array<{ id: string; action: string; entityType: string; entityId: string | null; actorEmail: string | null; createdAt: string }>;
      recentDocuments: Array<{ id: string; title: string; category: string; updatedAt: string; owner: { id: string; email: string } | null }>;
    };
  };
}

const PIE_COLORS = ["#2563eb", "#0891b2", "#7c3aed", "#059669", "#d97706", "#dc2626", "#64748b", "#0f172a"];

export function DashboardPage() {
  const { user } = useAuth();
  const [environmentId, setEnvironmentId] = useState("all");
  const [locationId, setLocationId] = useState("all");
  const [assetTypeId, setAssetTypeId] = useState("all");
  const [status, setStatus] = useState("all");

  const filters = {
    environmentId: environmentId === "all" ? undefined : environmentId,
    locationId: locationId === "all" ? undefined : locationId,
    assetTypeId: assetTypeId === "all" ? undefined : assetTypeId,
    status: status === "all" ? undefined : status,
  };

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

  const dashboard = useQuery({
    queryKey: ["dashboard", filters],
    queryFn: () => api.get<DashboardResponse>("/dashboard", filters),
  });

  const summary = dashboard.data?.data.summary;
  const charts = dashboard.data?.data.charts;
  const recent = dashboard.data?.data.recent;

  return (
    <div>
      <PageHeader
        title={`Good ${new Date().getHours() < 12 ? "morning" : new Date().getHours() < 18 ? "afternoon" : "evening"}, ${user?.firstName ?? "there"}`}
        description="Live view of your infrastructure inventory, capacity and operational activity."
        actions={
          <Button variant="outline" size="sm" onClick={() => void dashboard.refetch()}>
            <Activity className="h-3.5 w-3.5" /> Refresh
          </Button>
        }
      />

      <FilterBar className="mb-4">
        <FilterSelect
          value={environmentId}
          onValueChange={setEnvironmentId}
          placeholder="All environments"
          options={(environments.data?.data ?? []).map((environment) => ({ value: environment.id, label: environment.name }))}
        />
        <FilterSelect
          value={locationId}
          onValueChange={setLocationId}
          placeholder="All locations"
          options={(locations.data?.data ?? []).map((location) => ({ value: location.id, label: location.name }))}
        />
        <FilterSelect
          value={assetTypeId}
          onValueChange={setAssetTypeId}
          placeholder="All asset types"
          options={(assetTypes.data?.data ?? []).map((type) => ({ value: type.id, label: type.name }))}
        />
        <FilterSelect
          value={status}
          onValueChange={setStatus}
          placeholder="All statuses"
          options={["active", "inactive", "maintenance", "provisioning", "retired", "archived", "unknown"].map((value) => ({
            value,
            label: humanize(value),
          }))}
        />
        {dashboard.isFetching ? <span className="text-xs text-slate-400">Updating…</span> : null}
      </FilterBar>

      {dashboard.isError ? <ErrorState error={dashboard.error as Error} onRetry={() => void dashboard.refetch()} /> : null}

      {dashboard.isLoading || !summary || !charts || !recent ? (
        <LoadingState label="Loading dashboard…" />
      ) : (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <StatCard label="Total Assets" value={summary.totalAssets} icon={Boxes} href="/assets" tone="blue" hint={`${summary.archivedAssets} archived`} />
            <StatCard label="Physical Servers" value={summary.physicalServers} icon={Server} href="/servers" />
            <StatCard label="Virtual Machines" value={summary.virtualMachines} icon={Monitor} href="/virtual-machines" />
            <StatCard label="VMware Hosts" value={summary.vmwareHosts} icon={Layers} href="/vmware" />
            <StatCard label="Kubernetes Clusters" value={summary.kubernetesClusters} icon={Boxes} href="/kubernetes" hint={`${summary.kubernetesPods} pods`} />
            <StatCard label="Storage Systems" value={summary.storageSystems} icon={Database} href="/storage" />
            <StatCard label="Network Devices" value={summary.networkDevices} icon={Network} href="/network" />
            <StatCard label="Applications" value={summary.applications} icon={AppWindow} href="/applications" />
            <StatCard label="Active Services" value={summary.activeServices} icon={Activity} href="/services" tone="green" />
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            <ChartCard title="Assets by Environment" description="Distribution across deployment tiers">
              {charts.byEnvironment.length === 0 ? (
                <p className="py-16 text-center text-xs text-slate-500">No environment data</p>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={charts.byEnvironment} dataKey="value" nameKey="name" innerRadius={50} outerRadius={82} paddingAngle={2}>
                      {charts.byEnvironment.map((entry, index) => (
                        <Cell key={entry.key} fill={entry.color || PIE_COLORS[index % PIE_COLORS.length]} />
                      ))}
                    </Pie>
                    <ChartTooltip contentStyle={{ fontSize: 12, borderRadius: 8, borderColor: "#e2e8f0" }} />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                  </PieChart>
                </ResponsiveContainer>
              )}
            </ChartCard>

            <ChartCard title="Assets by Type" description="Inventory composition by asset type">
              {charts.byType.length === 0 ? (
                <p className="py-16 text-center text-xs text-slate-500">No asset data</p>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={charts.byType.slice(0, 6)} layout="vertical" margin={{ left: 8, right: 16, top: 4, bottom: 4 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#eef2f7" horizontal={false} />
                    <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: "#64748b" }} />
                    <YAxis type="category" dataKey="name" width={110} tick={{ fontSize: 11, fill: "#475569" }} />
                    <ChartTooltip contentStyle={{ fontSize: 12, borderRadius: 8, borderColor: "#e2e8f0" }} />
                    <Bar dataKey="value" fill="#2563eb" radius={[0, 4, 4, 0]} maxBarSize={22} />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </ChartCard>

            <ChartCard title="Assets by Operating System" description="Top platforms in the estate">
              {charts.byOperatingSystem.length === 0 ? (
                <p className="py-16 text-center text-xs text-slate-500">No operating system data</p>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={charts.byOperatingSystem.slice(0, 6)} layout="vertical" margin={{ left: 8, right: 16, top: 4, bottom: 4 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#eef2f7" horizontal={false} />
                    <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: "#64748b" }} />
                    <YAxis type="category" dataKey="name" width={150} tick={{ fontSize: 10, fill: "#475569" }} />
                    <ChartTooltip contentStyle={{ fontSize: 12, borderRadius: 8, borderColor: "#e2e8f0" }} />
                    <Bar dataKey="value" fill="#0891b2" radius={[0, 4, 4, 0]} maxBarSize={22} />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </ChartCard>
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            <SectionCard
              title="Storage Capacity Overview"
              description={`${formatBytes(charts.storage.usedBytes)} used of ${formatBytes(charts.storage.totalBytes)}`}
              className="lg:col-span-2"
              actions={<Link to="/storage" className="text-xs font-medium text-brand-600 hover:underline">View storage</Link>}
            >
              <div className="mb-4">
                <ProgressBar value={charts.storage.usagePercent} />
                <div className="mt-1 flex justify-between text-[11px] text-slate-500">
                  <span>{formatBytes(charts.storage.freeBytes)} free</span>
                  <span>{charts.storage.systems.length} systems</span>
                </div>
              </div>
              <div className="space-y-3">
                {charts.storage.systems.length === 0 ? (
                  <p className="py-6 text-center text-xs text-slate-500">No storage systems registered</p>
                ) : (
                  charts.storage.systems.slice(0, 5).map((system) => (
                    <div key={system.id} className="space-y-1">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <Link to={`/storage/${system.id}`} className="truncate font-medium text-slate-700 hover:underline">
                          {system.name}
                        </Link>
                        <span className="shrink-0 text-slate-400">
                          {formatBytes(system.usedBytes)} / {formatBytes(system.totalBytes)}
                        </span>
                      </div>
                      <ProgressBar value={system.usagePercent} />
                    </div>
                  ))
                )}
              </div>
            </SectionCard>

            <ChartCard title="Discovery Status" description="Jobs in the last 90 days" height={220}>
              {charts.discovery.length === 0 ? (
                <p className="py-12 text-center text-xs text-slate-500">No discovery jobs yet</p>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={charts.discovery} dataKey="value" nameKey="name" innerRadius={42} outerRadius={72} paddingAngle={2}>
                      {charts.discovery.map((entry, index) => (
                        <Cell key={entry.key} fill={PIE_COLORS[index % PIE_COLORS.length]} />
                      ))}
                    </Pie>
                    <ChartTooltip contentStyle={{ fontSize: 12, borderRadius: 8, borderColor: "#e2e8f0" }} />
                    <Legend wrapperStyle={{ fontSize: 11 }} formatter={(value) => humanize(String(value))} />
                  </PieChart>
                </ResponsiveContainer>
              )}
            </ChartCard>
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            <SectionCard title="Recently Added Assets" description="Newest inventory records" actions={<Link to="/assets" className="text-xs text-brand-600 hover:underline">All assets</Link>}>
              <ul className="divide-y divide-slate-100">
                {recent.recentAssets.length === 0 ? <li className="py-6 text-center text-xs text-slate-500">No assets yet</li> : null}
                {recent.recentAssets.map((asset) => (
                  <li key={asset.id} className="flex items-center justify-between gap-2 py-2">
                    <div className="min-w-0">
                      <Link to={`/assets/${asset.id}`} className="block truncate text-xs font-medium text-slate-800 hover:underline">
                        {asset.displayName ?? asset.hostname}
                      </Link>
                      <p className="truncate text-[11px] text-slate-400">{asset.assetType.name} · {formatDate(asset.createdAt)}</p>
                    </div>
                    <StatusBadge status={asset.status} />
                  </li>
                ))}
              </ul>
            </SectionCard>

            <SectionCard title="Recently Updated" description="Latest CMDB changes" actions={<Link to="/assets?sort=updatedAt:desc" className="text-xs text-brand-600 hover:underline">Open</Link>}>
              <ul className="divide-y divide-slate-100">
                {recent.recentlyUpdated.map((asset) => (
                  <li key={asset.id} className="flex items-center justify-between gap-2 py-2">
                    <div className="min-w-0">
                      <Link to={`/assets/${asset.id}`} className="block truncate text-xs font-medium text-slate-800 hover:underline">
                        {asset.displayName ?? asset.hostname}
                      </Link>
                      <p className="text-[11px] text-slate-400">{relativeTime(asset.updatedAt)}</p>
                    </div>
                    <StatusBadge status={asset.status} />
                  </li>
                ))}
              </ul>
            </SectionCard>

            <SectionCard title="Recent Discovery Jobs" description="Synchronisation activity" actions={<Link to="/discovery" className="text-xs text-brand-600 hover:underline">History</Link>}>
              <ul className="divide-y divide-slate-100">
                {recent.recentJobs.length === 0 ? <li className="py-6 text-center text-xs text-slate-500">No discovery jobs</li> : null}
                {recent.recentJobs.map((job) => (
                  <li key={job.id} className="flex items-start justify-between gap-2 py-2">
                    <div className="min-w-0">
                      <p className="truncate text-xs font-medium text-slate-800">{job.integration?.name ?? humanize(job.source)}</p>
                      <p className="text-[11px] text-slate-400">
                        {formatDateTime(job.createdAt)} · {job.createdCount} created, {job.updatedCount} updated
                      </p>
                    </div>
                    <StatusBadge status={job.status} />
                  </li>
                ))}
              </ul>
            </SectionCard>
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            <SectionCard
              title="Assets Requiring Attention"
              description="Maintenance, unowned or stale discovered records"
              className="lg:col-span-2"
              actions={<Link to="/assets?unowned=true" className="text-xs text-brand-600 hover:underline">Review</Link>}
            >
              {recent.attention.length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-500">Nothing needs attention right now.</p>
              ) : (
                <div className="grid gap-2 sm:grid-cols-2">
                  {recent.attention.map((asset) => (
                    <Link
                      key={asset.id}
                      to={`/assets/${asset.id}`}
                      className="rounded-lg border border-slate-200 px-3 py-2 transition-colors hover:border-slate-300 hover:bg-slate-50"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <p className="truncate text-xs font-medium text-slate-800">{asset.displayName ?? asset.hostname}</p>
                        <StatusBadge status={asset.status} />
                      </div>
                      <p className="mt-1 flex items-center gap-1 text-[11px] text-slate-400">
                        <ShieldAlert className="h-3 w-3" />
                        {!asset.ownerName ? "No owner assigned" : asset.lastDiscoveredAt ? `Last discovered ${relativeTime(asset.lastDiscoveredAt)}` : `Source: ${humanize(asset.source)}`}
                      </p>
                    </Link>
                  ))}
                </div>
              )}
            </SectionCard>

            <SectionCard title="Upcoming Maintenance" description="Scheduled work orders" actions={<Link to="/maintenance" className="text-xs text-brand-600 hover:underline">All</Link>}>
              {recent.upcomingMaintenance.length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-500">No upcoming maintenance.</p>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {recent.upcomingMaintenance.map((record) => (
                    <li key={record.id} className="py-2">
                      <div className="flex items-center gap-1.5">
                        <Wrench className="h-3 w-3 text-slate-400" />
                        <p className="truncate text-xs font-medium text-slate-800">{record.title}</p>
                      </div>
                      <p className="mt-0.5 text-[11px] text-slate-400">
                        {formatDate(record.startTime)} · {record.asset.displayName ?? record.asset.hostname}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </SectionCard>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <SectionCard title="Recently Modified Records" description="Audit trail of CMDB changes" actions={<Link to="/administration?tab=audit" className="text-xs text-brand-600 hover:underline">Audit log</Link>}>
              <ul className="divide-y divide-slate-100">
                {recent.recentAudit.length === 0 ? <li className="py-6 text-center text-xs text-slate-500">No audit entries</li> : null}
                {recent.recentAudit.map((entry) => (
                  <li key={entry.id} className="flex items-center justify-between gap-2 py-2">
                    <div className="min-w-0">
                      <p className="truncate text-xs font-medium text-slate-800">{humanize(entry.action.replace(/\./g, "_"))}</p>
                      <p className="truncate text-[11px] text-slate-400">
                        {entry.actorEmail ?? "system"} · {humanize(entry.entityType)}
                      </p>
                    </div>
                    <span className="shrink-0 text-[11px] text-slate-400">{relativeTime(entry.createdAt)}</span>
                  </li>
                ))}
              </ul>
            </SectionCard>

            <SectionCard title="Recently Updated Documentation" description="Knowledge base activity" actions={<Link to="/documentation" className="text-xs text-brand-600 hover:underline">Library</Link>}>
              <ul className="divide-y divide-slate-100">
                {recent.recentDocuments.length === 0 ? <li className="py-6 text-center text-xs text-slate-500">No documents yet</li> : null}
                {recent.recentDocuments.map((document) => (
                  <li key={document.id} className="flex items-center justify-between gap-2 py-2">
                    <div className="min-w-0">
                      <Link to={`/documentation/${document.id}`} className="block truncate text-xs font-medium text-slate-800 hover:underline">
                        {document.title}
                      </Link>
                      <p className="text-[11px] text-slate-400">{humanize(document.category)}</p>
                    </div>
                    <span className="shrink-0 text-[11px] text-slate-400">{relativeTime(document.updatedAt)}</span>
                  </li>
                ))}
              </ul>
            </SectionCard>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
            <Radar className="h-3 w-3" />
            Metrics are computed from live database records. Discovery execution providers are enabled in a later phase.
            <span className="ml-auto flex items-center gap-1">
              <HardDrive className="h-3 w-3" /> {formatBytes(charts.storage.totalBytes)} total managed capacity
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
