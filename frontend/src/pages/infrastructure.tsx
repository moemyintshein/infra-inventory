import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { AppWindow, Boxes, Database, Layers, Monitor, Network, Server, ArrowRight } from "lucide-react";
import { api } from "@/lib/api";
import { formatBytes, humanize } from "@/lib/utils";
import { PageHeader, ProgressBar, SectionCard, StatusBadge } from "@/components/shared/common";
import { ErrorState, LoadingState } from "@/components/shared/states";
import { Card } from "@/components/ui/primitives";

interface OverviewResponse {
  data: {
    summary: Record<string, number>;
    charts: {
      byEnvironment: Array<{ key: string; name: string; color: string; value: number }>;
      distribution: Array<{ key: string; name: string; value: number }>;
      storage: { totalBytes: string; usedBytes: string; freeBytes: string; usagePercent: number };
    };
    recent: { recentAssets: Array<{ id: string; hostname: string; displayName: string | null; status: string; assetType: { name: string; category: string } }> };
  };
}

const CATEGORY_LINKS = [
  { key: "physical_server", label: "Physical Servers", icon: Server, href: "/servers", summaryKey: "physicalServers" },
  { key: "virtual_machine", label: "Virtual Machines", icon: Monitor, href: "/virtual-machines", summaryKey: "virtualMachines" },
  { key: "hypervisor", label: "Hypervisors", icon: Layers, href: "/vmware", summaryKey: "vmwareHosts" },
  { key: "kubernetes_cluster", label: "Kubernetes", icon: Boxes, href: "/kubernetes", summaryKey: "kubernetesClusters" },
  { key: "storage_system", label: "Storage", icon: Database, href: "/storage", summaryKey: "storageSystems" },
  { key: "network_switch", label: "Network", icon: Network, href: "/network", summaryKey: "networkDevices" },
  { key: "application", label: "Applications", icon: AppWindow, href: "/applications", summaryKey: "applications" },
];

export function InfrastructurePage() {
  const overview = useQuery({
    queryKey: ["dashboard", "infrastructure"],
    queryFn: () => api.get<OverviewResponse>("/dashboard"),
  });

  if (overview.isLoading) return <LoadingState label="Loading infrastructure overview…" />;
  if (overview.isError || !overview.data) return <ErrorState error={overview.error as Error} onRetry={() => void overview.refetch()} />;

  const { summary, charts, recent } = overview.data.data;
  const distributionByCategory = new Map(charts.distribution.map((item) => [item.key, item.value]));

  return (
    <div>
      <PageHeader
        title="Infrastructure"
        description="A single view of every managed component across compute, virtualisation, storage and networking."
        breadcrumbs={[{ label: "Infrastructure" }]}
        actions={
          <Link to="/assets" className="inline-flex items-center gap-1 text-xs font-medium text-brand-600 hover:underline">
            Browse all assets <ArrowRight className="h-3 w-3" />
          </Link>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {CATEGORY_LINKS.map((category) => {
          const Icon = category.icon;
          const count = summary[category.summaryKey] ?? 0;
          const categoryKey = category.key === "network_switch" ? "network_switch" : category.key;
          const distribution = distributionByCategory.get(categoryKey) ?? (category.key === "application" ? summary.applications : 0);
          return (
            <Link key={category.key} to={category.href}>
              <Card className="group h-full p-4 transition-colors hover:border-slate-300 hover:bg-slate-50/60">
                <div className="flex items-start justify-between">
                  <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
                    <Icon className="h-4 w-4" />
                  </div>
                  <ArrowRight className="h-4 w-4 text-slate-300 transition-transform group-hover:translate-x-0.5 group-hover:text-slate-500" />
                </div>
                <p className="mt-3 text-2xl font-semibold tracking-tight text-slate-900">{count}</p>
                <p className="text-xs font-medium text-slate-600">{category.label}</p>
                <p className="mt-1 text-[11px] text-slate-400">
                  {category.key === "application" ? "Business applications tracked" : `${distribution} record(s) in the CMDB`}
                </p>
              </Card>
            </Link>
          );
        })}
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <SectionCard title="Assets by environment" description="Where infrastructure is deployed" className="lg:col-span-2">
          <div className="space-y-3">
            {charts.byEnvironment.map((environment) => {
              const total = charts.byEnvironment.reduce((sum, item) => sum + item.value, 0);
              const share = total > 0 ? (environment.value / total) * 100 : 0;
              return (
                <div key={environment.key}>
                  <div className="mb-1 flex items-center justify-between text-xs">
                    <span className="flex items-center gap-1.5 text-slate-700">
                      <span className="h-2 w-2 rounded-full" style={{ backgroundColor: environment.color }} />
                      {environment.name}
                    </span>
                    <span className="text-slate-500">
                      {environment.value} · {share.toFixed(0)}%
                    </span>
                  </div>
                  <ProgressBar value={share} />
                </div>
              );
            })}
            {charts.byEnvironment.length === 0 ? <p className="py-6 text-center text-xs text-slate-500">No environment data.</p> : null}
          </div>
        </SectionCard>

        <SectionCard title="Managed storage" description="Capacity across storage systems">
          <p className="text-2xl font-semibold text-slate-900">{formatBytes(charts.storage.totalBytes)}</p>
          <p className="text-xs text-slate-500">total managed capacity</p>
          <div className="mt-3">
            <ProgressBar value={charts.storage.usagePercent} />
          </div>
          <div className="mt-2 flex justify-between text-[11px] text-slate-500">
            <span>{formatBytes(charts.storage.usedBytes)} used</span>
            <span>{formatBytes(charts.storage.freeBytes)} free</span>
          </div>
          <Link to="/storage" className="mt-4 inline-flex items-center gap-1 text-xs font-medium text-brand-600 hover:underline">
            Storage inventory <ArrowRight className="h-3 w-3" />
          </Link>
        </SectionCard>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <SectionCard title="Asset distribution" description="Number of records per asset category">
          <div className="grid grid-cols-2 gap-2">
            {charts.distribution.map((item) => (
              <div key={item.key} className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-xs">
                <span className="text-slate-600">{humanize(item.name)}</span>
                <span className="font-semibold text-slate-900">{item.value}</span>
              </div>
            ))}
            {charts.distribution.length === 0 ? <p className="col-span-2 py-4 text-center text-xs text-slate-500">No assets yet.</p> : null}
          </div>
        </SectionCard>

        <SectionCard title="Newest assets" description="Recently registered infrastructure" actions={<Link to="/assets" className="text-xs text-brand-600 hover:underline">All assets</Link>}>
          <ul className="divide-y divide-slate-100">
            {recent.recentAssets.map((asset) => (
              <li key={asset.id} className="flex items-center justify-between gap-2 py-2">
                <div className="min-w-0">
                  <Link to={`/assets/${asset.id}`} className="block truncate text-xs font-medium text-slate-800 hover:underline">
                    {asset.displayName ?? asset.hostname}
                  </Link>
                  <p className="text-[11px] text-slate-400">{asset.assetType.name}</p>
                </div>
                <StatusBadge status={asset.status} />
              </li>
            ))}
            {recent.recentAssets.length === 0 ? <li className="py-6 text-center text-xs text-slate-500">No assets yet.</li> : null}
          </ul>
        </SectionCard>
      </div>

      <p className="mt-4 flex items-center gap-1.5 text-[11px] text-slate-400">
        <Boxes className="h-3 w-3" /> All counts are computed from the live CMDB. Archived assets are excluded.
      </p>
    </div>
  );
}
