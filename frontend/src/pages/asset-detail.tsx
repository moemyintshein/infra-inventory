import { useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Archive,
  ArchiveRestore,
  FileText,
  GitFork,
  Pencil,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { api, type ListResponse } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatBytes, formatDate, formatDateTime, formatMemory, humanize, percent, relativeTime } from "@/lib/utils";
import { DetailGrid, DetailRow, PageHeader, ProgressBar, SectionCard, StatusBadge } from "@/components/shared/common";
import { LoadingState } from "@/components/shared/states";
import { Button } from "@/components/ui/primitives";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/overlays";
import { ConfirmDialog } from "@/components/ui/dialog";
import { AssetFormModal } from "@/features/assets/asset-form";
import { AssetTagsCard, TagBadge } from "@/features/assets/asset-tags";
import { AssetCustomFieldsCard } from "@/features/assets/asset-custom-fields";
import { AssetAttachments } from "@/features/assets/asset-attachments";
import type { AssetRow, AuditLogRow, CustomFieldEntry, Tag } from "@/lib/types";

type AnyRecord = Record<string, unknown>;

interface AssetDetail extends AssetRow {
  serverDetail?: AnyRecord | null;
  hypervisor?: AnyRecord | null;
  virtualMachine?: AnyRecord | null;
  storageSystem?: AnyRecord | null;
  networkDevice?: AnyRecord | null;
  datastore?: AnyRecord | null;
  interfaces?: AnyRecord[];
  ipAddresses?: AnyRecord[];
  applicationServers?: AnyRecord[];
  assetServices?: AnyRecord[];
  ports?: AnyRecord[];
  webServices?: AnyRecord[];
  relationshipsOut?: AnyRecord[];
  relationshipsIn?: AnyRecord[];
  documents?: AnyRecord[];
  maintenanceRecords?: AnyRecord[];
  discoveryResults?: AnyRecord[];
  tags?: Tag[];
  customFields?: CustomFieldEntry[];
}

const TABS = [
  ["overview", "Overview"],
  ["lifecycle", "Lifecycle"],
  ["hardware", "Hardware"],
  ["os", "Operating System"],
  ["network", "Network"],
  ["applications", "Applications"],
  ["services", "Services"],
  ["ports", "Ports"],
  ["storage", "Storage"],
  ["relationships", "Relationships"],
  ["documents", "Documents"],
  ["attachments", "Attachments"],
  ["discovery", "Discovery History"],
  ["audit", "Audit History"],
] as const;

export function AssetDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { hasPermission } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const [tab, setTab] = useState(searchParams.get("tab") ?? "overview");
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const asset = useQuery({
    queryKey: ["asset", id],
    queryFn: () => api.get<{ data: AssetDetail }>(`/assets/${id}`),
    enabled: Boolean(id),
  });

  const audit = useQuery({
    queryKey: ["asset-audit", id],
    queryFn: () => api.get<ListResponse<AuditLogRow>>(`/assets/${id}/audit`, { pageSize: 100 }),
    enabled: Boolean(id) && tab === "audit",
  });

  const onTabChange = (value: string) => {
    setTab(value);
    searchParams.set("tab", value);
    setSearchParams(searchParams, { replace: true });
  };

  const archiveMutation = useMutation({
    mutationFn: (action: "archive" | "restore") => api.post(`/assets/${id}/${action}`, {}),
    onSuccess: async () => {
      toast.success("Asset updated");
      await queryClient.invalidateQueries({ queryKey: ["asset", id] });
      await queryClient.invalidateQueries({ queryKey: ["assets"] });
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const deleteMutation = useMutation({
    mutationFn: () => api.delete(`/assets/${id}`),
    onSuccess: async () => {
      toast.success("Asset deleted");
      await queryClient.invalidateQueries({ queryKey: ["assets"] });
      navigate("/assets");
    },
    onError: (error: Error) => toast.error(error.message),
  });

  if (asset.isLoading) return <LoadingState label="Loading asset…" />;
  if (asset.isError || !asset.data) {
    return (
      <div className="surface p-8 text-center">
        <p className="text-sm font-medium text-slate-800">Asset not found</p>
        <p className="mt-1 text-xs text-slate-500">{(asset.error as Error | null)?.message ?? "The record may have been deleted."}</p>
        <Button variant="outline" size="sm" className="mt-4" onClick={() => navigate("/assets")}>
          Back to assets
        </Button>
      </div>
    );
  }

  const data = asset.data.data;
  const isArchived = data.status === "archived";

  return (
    <div>
      <PageHeader
        title={data.displayName ?? data.hostname}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-xs text-slate-500">{data.hostname}</span>
            <StatusBadge status={data.status} />
            {data.environment ? (
              <span className="inline-flex items-center gap-1.5 text-xs text-slate-600">
                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: data.environment.color ?? "#94a3b8" }} />
                {data.environment.name}
              </span>
            ) : null}
            <span className="text-xs text-slate-400">{data.assetType?.name}</span>
            {(data.tags ?? []).map((tag) => <TagBadge key={tag.id} tag={tag} />)}
          </span>
        }
        breadcrumbs={[
          { label: "Assets", href: "/assets" },
          { label: data.assetType?.name ?? "Asset", href: "/assets" },
          { label: data.hostname },
        ]}
        actions={
          <>
            <Button variant="outline" size="sm" onClick={() => navigate(`/relationships?asset=${data.id}`)}>
              <GitFork className="h-3.5 w-3.5" /> Topology
            </Button>
            {hasPermission("asset:write") ? (
              <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
                <Pencil className="h-3.5 w-3.5" /> Edit
              </Button>
            ) : null}
            {hasPermission("asset:write") ? (
              <Button variant="outline" size="sm" loading={archiveMutation.isPending} onClick={() => archiveMutation.mutate(isArchived ? "restore" : "archive")}>
                {isArchived ? <ArchiveRestore className="h-3.5 w-3.5" /> : <Archive className="h-3.5 w-3.5" />}
                {isArchived ? "Restore" : "Archive"}
              </Button>
            ) : null}
            {hasPermission("asset:delete") ? (
              <Button variant="ghost" size="icon-sm" className="text-red-600 hover:bg-red-50" onClick={() => setConfirmDelete(true)} aria-label="Delete asset">
                <Trash2 className="h-4 w-4" />
              </Button>
            ) : null}
          </>
        }
      />

      <div className="surface overflow-hidden">
        <Tabs value={tab} onValueChange={onTabChange}>
          <div className="overflow-x-auto px-3 pt-2">
            <TabsList>
              {TABS.map(([value, label]) => (
                <TabsTrigger key={value} value={value} className="whitespace-nowrap">
                  {label}
                </TabsTrigger>
              ))}
            </TabsList>
          </div>

          <div className="p-4">
            <TabsContent value="overview" className="mt-0">
              <div className="grid gap-4 lg:grid-cols-3">
                <SectionCard title="Asset information" className="lg:col-span-2" contentClassName="px-4 py-2">
                  <DetailGrid>
                    <DetailRow label="Hostname" value={<span className="font-mono text-xs">{data.hostname}</span>} />
                    <DetailRow label="Asset tag" value={data.assetTag ?? "—"} />
                    <DetailRow label="Code" value={<span className="font-mono text-xs">{data.assetCode ?? "—"}</span>} />
                    <DetailRow label="Category" value={data.assetCategory ?? "—"} />
                    <DetailRow label="Asset type" value={data.assetType?.name} />
                    <DetailRow label="Primary IP" value={<span className="font-mono text-xs">{data.primaryIp ?? "—"}</span>} />
                    <DetailRow label="Management IP" value={<span className="font-mono text-xs">{data.managementIp ?? "—"}</span>} />
                    <DetailRow label="Environment" value={data.environment?.name ?? "—"} />
                    <DetailRow label="Location" value={data.location ? `${data.location.name}${data.location.code ? ` (${data.location.code})` : ""}` : "—"} />
                    <DetailRow label="Rack" value={data.rack ? `${data.rack.name}${data.rackUnit ? ` · ${data.rackUnit}` : ""}` : "—"} />
                    <DetailRow label="Datacenter" value={data.datacenter ?? "—"} />
                    <DetailRow
                      label="Operating system"
                      value={data.operatingSystem ? `${data.operatingSystem.name} ${data.operatingSystem.version}` : (data.osVersion ?? "—")}
                    />
                    <DetailRow label="Owner" value={
                      data.ownerName || data.ownerEmail ? (
                        <span>
                          {data.ownerName ?? "—"}
                          {data.ownerEmail ? <span className="ml-1 text-xs text-slate-500">&lt;{data.ownerEmail}&gt;</span> : null}
                        </span>
                      ) : (
                        <span className="text-amber-600">No owner assigned</span>
                      )
                    } />
                    <DetailRow label="Status" value={<StatusBadge status={data.status} />} />
                    <DetailRow label="Source" value={humanize(data.source)} />
                    <DetailRow label="Last discovered" value={data.lastDiscoveredAt ? formatDateTime(data.lastDiscoveredAt) : "Never"} />
                    <DetailRow label="Created" value={formatDateTime(data.createdAt)} />
                    <DetailRow label="Updated" value={formatDateTime(data.updatedAt)} />
                  </DetailGrid>
                </SectionCard>

                <div className="space-y-4">
                  <SectionCard title="Resource summary">
                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <SummaryTile label="CPU cores" value={data.cpuCores ?? "—"} />
                      <SummaryTile label="Memory" value={formatMemory(data.memoryMb)} />
                      <SummaryTile label="Disk" value={formatBytes(data.diskBytes)} />
                      <SummaryTile label="Services" value={data.assetServices?.length ?? 0} />
                      <SummaryTile label="Ports" value={data.ports?.length ?? 0} />
                      <SummaryTile label="Applications" value={data.applicationServers?.length ?? 0} />
                      <SummaryTile label="IP addresses" value={data.ipAddresses?.length ?? 0} />
                      <SummaryTile label="Relationships" value={(data.relationshipsOut?.length ?? 0) + (data.relationshipsIn?.length ?? 0)} />
                    </div>
                  </SectionCard>

                  <SectionCard title="Description">
                    <p className="whitespace-pre-wrap text-xs leading-5 text-slate-600">{data.description || "No description recorded."}</p>
                  </SectionCard>

                  <SectionCard title="Quick links">
                    <div className="flex flex-col gap-2 text-xs">
                      <Link to={`/relationships?asset=${data.id}`} className="flex items-center gap-1.5 text-brand-600 hover:underline">
                        <GitFork className="h-3.5 w-3.5" /> View infrastructure topology
                      </Link>
                      <button type="button" className="flex items-center gap-1.5 text-left text-brand-600 hover:underline" onClick={() => onTabChange("documents")}>
                        <FileText className="h-3.5 w-3.5" /> Linked documentation ({data.documents?.length ?? 0})
                      </button>
                    </div>
                  </SectionCard>
                </div>
              </div>

              <div className="mt-4 grid gap-4 lg:grid-cols-2">
                <AssetTagsCard asset={data} canEdit={hasPermission("asset:write")} />
                <AssetCustomFieldsCard
                  assetId={data.id}
                  entries={data.customFields ?? []}
                  canEdit={hasPermission("asset:write")}
                />
              </div>
            </TabsContent>

            <TabsContent value="lifecycle" className="mt-0">
              <div className="grid gap-4 lg:grid-cols-2">
                <SectionCard title="Commercial" contentClassName="px-4 py-2">
                  <DetailGrid>
                    <DetailRow label="Vendor" value={String(data.vendor ?? "—")} />
                    <DetailRow label="Purchase date" value={formatDate(data.purchaseDate as string | null)} />
                    <DetailRow
                      label="Purchase price"
                      value={
                        data.purchasePrice != null
                          ? `${String(data.currency ?? "")} ${Number(data.purchasePrice).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`.trim()
                          : "—"
                      }
                    />
                    <DetailRow label="Purchase order" value={String(data.purchaseOrder ?? "—")} />
                    <DetailRow label="Cost centre" value={String(data.costCenter ?? "—")} />
                  </DetailGrid>
                </SectionCard>
                <SectionCard title="Coverage and lifecycle" contentClassName="px-4 py-2">
                  <DetailGrid>
                    <DetailRow label="Warranty" value={`${formatDate(data.warrantyStart as string | null)} → ${formatDate(data.warrantyEnd as string | null)}`} />
                    <DetailRow label="Support contract" value={String(data.supportContract ?? "—")} />
                    <DetailRow label="Support expiry" value={formatDate(data.supportExpiry as string | null)} />
                    <DetailRow label="Licence type" value={String(data.licenseType ?? "—")} />
                    <DetailRow label="Licence expiry" value={formatDate(data.licenseExpiry as string | null)} />
                    <DetailRow label="End of life" value={formatDate(data.endOfLife as string | null)} />
                  </DetailGrid>
                </SectionCard>
              </div>
              <p className="mt-3 text-[11px] text-slate-400">
                Expiry warnings and missing commercial data appear in the Data quality centre.
              </p>
            </TabsContent>

            <TabsContent value="hardware" className="mt-0">
              <div className="grid gap-4 lg:grid-cols-2">
                <SectionCard title="Hardware profile" contentClassName="px-4 py-2">
                  <DetailGrid>
                    <DetailRow label="Manufacturer" value={data.manufacturer ?? "—"} />
                    <DetailRow label="Model" value={data.model ?? "—"} />
                    <DetailRow label="Serial number" value={<span className="font-mono text-xs">{data.serialNumber ?? "—"}</span>} />
                    <DetailRow label="CPU model" value={data.cpuModel ?? "—"} />
                    <DetailRow label="CPU cores" value={data.cpuCores ?? "—"} />
                    <DetailRow label="Memory" value={formatMemory(data.memoryMb)} />
                    <DetailRow label="Disk capacity" value={formatBytes(data.diskBytes)} />
                    {data.serverDetail ? (
                      <>
                        <DetailRow label="Form factor" value={String(data.serverDetail.formFactor ?? "—")} />
                        <DetailRow label="CPU sockets" value={String(data.serverDetail.cpuSockets ?? "—")} />
                        <DetailRow label="CPU threads" value={String(data.serverDetail.cpuThreads ?? "—")} />
                        <DetailRow label="RAID controller" value={String(data.serverDetail.raidController ?? "—")} />
                        <DetailRow label="BIOS version" value={String(data.serverDetail.biosVersion ?? "—")} />
                        <DetailRow label="Out-of-band" value={data.serverDetail.iloType ? `${data.serverDetail.iloType} · ${data.serverDetail.iloIp ?? "no IP"}` : "—"} />
                        <DetailRow label="Power state" value={humanize(String(data.serverDetail.powerState ?? ""))} />
                      </>
                    ) : null}
                  </DetailGrid>
                </SectionCard>

                <div className="space-y-4">
                  {data.hypervisor ? (
                    <SectionCard title="Hypervisor">
                      <DetailGrid>
                        <DetailRow label="Version" value={String(data.hypervisor.version ?? "—")} />
                        <DetailRow label="Build" value={String(data.hypervisor.buildNumber ?? "—")} />
                        <DetailRow label="Connection" value={<StatusBadge status={String(data.hypervisor.connectionState)} />} />
                        <DetailRow label="Hosted VMs" value={String(data.hypervisor.vmCount ?? 0)} />
                        <DetailRow label="Cluster" value={String((data.hypervisor.cluster as AnyRecord | null)?.name ?? "—")} />
                      </DetailGrid>
                    </SectionCard>
                  ) : null}

                  {data.virtualMachine ? (
                    <SectionCard title="Virtual machine">
                      <DetailGrid>
                        <DetailRow label="Guest OS" value={String(data.virtualMachine.guestOs ?? "—")} />
                        <DetailRow label="Power state" value={<StatusBadge status={String(data.virtualMachine.powerState)} />} />
                        <DetailRow label="vCPU" value={String(data.virtualMachine.vcpu ?? "—")} />
                        <DetailRow label="Memory" value={formatMemory(data.virtualMachine.memoryMb as number | null)} />
                        <DetailRow label="Provisioned" value={formatBytes(data.virtualMachine.provisionedDiskBytes as string)} />
                        <DetailRow label="Host" value={String(((data.virtualMachine.hypervisor as AnyRecord | null)?.asset as AnyRecord | null)?.hostname ?? "—")} />
                        <DetailRow label="BIOS UUID" value={<span className="font-mono text-[11px]">{String(data.virtualMachine.biosUuid ?? "—")}</span>} />
                      </DetailGrid>
                    </SectionCard>
                  ) : null}

                  {data.storageSystem ? (
                    <SectionCard title="Storage system">
                      <DetailGrid>
                        <DetailRow label="Vendor" value={String(data.storageSystem.vendor)} />
                        <DetailRow label="Model" value={String(data.storageSystem.model ?? "—")} />
                        <DetailRow label="Firmware" value={String(data.storageSystem.firmwareVersion ?? "—")} />
                        <DetailRow label="Health" value={<StatusBadge status={String(data.storageSystem.healthStatus)} />} />
                        <DetailRow label="Capacity" value={`${formatBytes(data.storageSystem.usedBytes as string)} / ${formatBytes(data.storageSystem.totalBytes as string)}`} />
                      </DetailGrid>
                      <div className="mt-2">
                        <ProgressBar value={Number(data.storageSystem.usagePercent ?? 0)} />
                      </div>
                    </SectionCard>
                  ) : null}

                  {data.networkDevice ? (
                    <SectionCard title="Network device">
                      <DetailGrid>
                        <DetailRow label="Role" value={humanize(String(data.networkDevice.deviceRole))} />
                        <DetailRow label="Vendor" value={String(data.networkDevice.vendor ?? "—")} />
                        <DetailRow label="Model" value={String(data.networkDevice.model ?? "—")} />
                        <DetailRow label="Firmware" value={String(data.networkDevice.firmware ?? "—")} />
                        <DetailRow label="Ports" value={String(data.networkDevice.portCount ?? "—")} />
                      </DetailGrid>
                    </SectionCard>
                  ) : null}
                </div>
              </div>
            </TabsContent>

            <TabsContent value="os" className="mt-0">
              <SectionCard title="Operating system">
                <DetailGrid>
                  <DetailRow label="Operating system" value={data.operatingSystem ? `${data.operatingSystem.name} ${data.operatingSystem.version}` : "Not recorded"} />
                  <DetailRow label="Version override" value={data.osVersion ?? "—"} />
                  <DetailRow label="Family" value={data.operatingSystem ? humanize(String((data.operatingSystem as AnyRecord).family)) : "—"} />
                  <DetailRow label="Vendor" value={String((data.operatingSystem as AnyRecord | null)?.vendor ?? "—")} />
                  <DetailRow label="End of life" value={formatDate(String((data.operatingSystem as AnyRecord | null)?.eolDate ?? ""))} />
                </DetailGrid>
              </SectionCard>
            </TabsContent>

            <TabsContent value="network" className="mt-0 space-y-4">
              <SectionCard title="Network interfaces" description={`${data.interfaces?.length ?? 0} interface(s) recorded`}>
                <SimpleTable
                  columns={["Name", "Type", "MAC address", "IP address", "VLAN", "Speed", "Status"]}
                  rows={(data.interfaces ?? []).map((iface) => [
                    String(iface.name),
                    humanize(String(iface.type)),
                    <span className="font-mono text-[11px]">{String(iface.macAddress ?? "—")}</span>,
                    <span className="font-mono text-[11px]">{String(iface.ipAddress ?? "—")}</span>,
                    (iface.vlan as AnyRecord | null) ? `${(iface.vlan as AnyRecord).vlanId} · ${(iface.vlan as AnyRecord).name}` : "—",
                    iface.speedMbps ? `${Number(iface.speedMbps) / 1000} Gbps` : "—",
                    <StatusBadge status={String(iface.status)} />,
                  ])}
                  emptyMessage="No network interfaces recorded for this asset."
                />
              </SectionCard>

              <SectionCard title="IP addresses" description={`${data.ipAddresses?.length ?? 0} address(es)`}>
                <SimpleTable
                  columns={["Address", "Subnet", "VLAN", "Status", "Hostname"]}
                  rows={(data.ipAddresses ?? []).map((ip) => [
                    <span className="font-mono text-[11px]">{String(ip.address)}</span>,
                    String((ip.subnet as AnyRecord | null)?.cidr ?? "—"),
                    (ip.vlan as AnyRecord | null) ? String((ip.vlan as AnyRecord).vlanId) : "—",
                    <StatusBadge status={String(ip.assignmentStatus)} />,
                    String(ip.hostname ?? "—"),
                  ])}
                  emptyMessage="No IP addresses linked to this asset."
                />
              </SectionCard>
            </TabsContent>

            <TabsContent value="applications" className="mt-0">
              <SectionCard title="Hosted applications" description={`${data.applicationServers?.length ?? 0} application link(s)`}>
                <SimpleTable
                  columns={["Application", "Code", "Role", "Criticality", "Environment"]}
                  rows={(data.applicationServers ?? []).map((link) => {
                    const application = link.application as AnyRecord;
                    return [
                      <Link to={`/applications/${application.id}`} className="font-medium text-brand-600 hover:underline">
                        {String(application.name)}
                      </Link>,
                      String(application.code),
                      String(link.role),
                      <StatusBadge status={String(application.criticality)} />,
                      String((link.environment as AnyRecord | null)?.name ?? "—"),
                    ];
                  })}
                  emptyMessage="This asset is not linked to any application."
                />
              </SectionCard>
            </TabsContent>

            <TabsContent value="services" className="mt-0">
              <SectionCard title="Installed services" description={`${data.assetServices?.length ?? 0} service(s)`}>
                <SimpleTable
                  columns={["Service", "Version", "Process", "Startup", "Status", "Source", "Last discovered"]}
                  rows={(data.assetServices ?? []).map((entry) => {
                    const service = entry.service as AnyRecord;
                    return [
                      <span>
                        <span className="block text-xs font-medium text-slate-800">{String(service.displayName ?? service.name)}</span>
                        <span className="text-[11px] text-slate-400">{String(service.name)}</span>
                      </span>,
                      String(entry.version ?? service.version ?? "—"),
                      <span className="font-mono text-[11px]">{String(entry.processName ?? "—")}</span>,
                      humanize(String(entry.startupType)),
                      <StatusBadge status={String(entry.runningStatus)} />,
                      humanize(String(entry.source)),
                      entry.lastDiscoveredAt ? relativeTime(String(entry.lastDiscoveredAt)) : "—",
                    ];
                  })}
                  emptyMessage="No services recorded for this asset."
                />
              </SectionCard>
            </TabsContent>

            <TabsContent value="ports" className="mt-0">
              <SectionCard title="Ports" description={`${data.ports?.length ?? 0} port(s) — discovered listeners and documented firewall rules`}>
                <SimpleTable
                  columns={["Port", "Protocol", "Service", "Process", "Bind address", "State", "Type", "Source"]}
                  rows={(data.ports ?? []).map((port) => [
                    <span className="font-mono text-xs font-medium">{String(port.portNumber)}</span>,
                    String(port.protocol).toUpperCase(),
                    String(port.serviceName ?? "—"),
                    String(port.processName ?? "—"),
                    <span className="font-mono text-[11px]">{String(port.bindAddress)}</span>,
                    <StatusBadge status={String(port.listeningStatus)} />,
                    port.isFirewallRule ? <StatusBadge status="reserved" label="Firewall rule" /> : "Discovered",
                    humanize(String(port.source)),
                  ])}
                  emptyMessage="No ports recorded for this asset."
                />
              </SectionCard>
            </TabsContent>

            <TabsContent value="storage" className="mt-0 space-y-4">
              {data.storageSystem ? (
                <>
                  <SectionCard
                    title="Pools"
                    description={`${((data.storageSystem as AnyRecord).pools as AnyRecord[] | undefined)?.length ?? 0} pool(s)`}
                  >
                    <SimpleTable
                      columns={["Pool", "Type", "Total", "Used", "Free", "Utilisation", "Health"]}
                      rows={(((data.storageSystem as AnyRecord).pools as AnyRecord[] | undefined) ?? []).map((pool) => [
                        String(pool.name),
                        String(pool.poolType ?? "—"),
                        formatBytes(pool.totalBytes as string),
                        formatBytes(pool.usedBytes as string),
                        formatBytes(pool.freeBytes as string),
                        <ProgressBar value={Number(pool.usagePercent ?? 0)} className="w-40" />,
                        <StatusBadge status={String(pool.healthStatus)} />,
                      ])}
                      emptyMessage="No pools recorded for this storage system."
                    />
                  </SectionCard>
                  <SectionCard
                    title="Volumes"
                    description={`${((data.storageSystem as AnyRecord).volumes as AnyRecord[] | undefined)?.length ?? 0} volume(s)`}
                  >
                    <SimpleTable
                      columns={["Volume", "Capacity", "Used", "LUN", "Provisioning", "Mappings"]}
                      rows={(((data.storageSystem as AnyRecord).volumes as AnyRecord[] | undefined) ?? []).map((volume) => [
                        String(volume.name),
                        formatBytes(volume.capacityBytes as string),
                        formatBytes(volume.usedBytes as string),
                        String(volume.lunId ?? "—"),
                        String(volume.provisioningType ?? "—"),
                        ((volume.mappings as AnyRecord[] | undefined) ?? []).map((mapping) => String(mapping.hostName)).join(", ") || "—",
                      ])}
                      emptyMessage="No volumes recorded for this storage system."
                    />
                  </SectionCard>
                </>
              ) : null}

              {data.virtualMachine ? (
                <SectionCard title="Datastores">
                  <SimpleTable
                    columns={["Datastore", "Capacity", "Used", "Utilisation"]}
                    rows={(((data.virtualMachine as AnyRecord).datastores as AnyRecord[] | undefined) ?? []).map((entry) => {
                      const store = entry.datastore as AnyRecord;
                      return [
                        String(store.name),
                        formatBytes(store.capacityBytes as string),
                        formatBytes(store.usedBytes as string),
                        <ProgressBar
                          value={Number(store.capacityBytes) > 0 ? (Number(store.usedBytes) / Number(store.capacityBytes)) * 100 : 0}
                          className="w-40"
                        />,
                      ];
                    })}
                    emptyMessage="No datastore mapping recorded."
                  />
                </SectionCard>
              ) : null}

              {data.datastore ? (
                <SectionCard title="Datastore capacity">
                  <DetailGrid>
                    <DetailRow label="Name" value={String(data.datastore.name)} />
                    <DetailRow label="Type" value={String(data.datastore.type ?? "—")} />
                    <DetailRow label="Capacity" value={formatBytes(data.datastore.capacityBytes as string)} />
                    <DetailRow label="Used" value={formatBytes(data.datastore.usedBytes as string)} />
                    <DetailRow label="Free" value={formatBytes(data.datastore.freeBytes as string)} />
                    <DetailRow label="Utilisation" value={percent(Number(data.datastore.usagePercent ?? 0))} />
                  </DetailGrid>
                </SectionCard>
              ) : null}

              {!data.storageSystem && !data.virtualMachine && !data.datastore ? (
                <SectionCard title="Storage">
                  <p className="py-6 text-center text-xs text-slate-500">No storage information is linked to this asset.</p>
                </SectionCard>
              ) : null}
            </TabsContent>

            <TabsContent value="relationships" className="mt-0 space-y-4">
              <SectionCard
                title="Relationships"
                description="Verified relationships are maintained deliberately; inferred links come from discovery."
                actions={
                  <Link to={`/relationships?asset=${data.id}`} className="text-xs text-brand-600 hover:underline">
                    Open topology
                  </Link>
                }
              >
                <SimpleTable
                  columns={["Direction", "Relationship", "Asset", "Type", "Verified"]}
                  rows={[
                    ...(data.relationshipsOut ?? []).map((relationship) => {
                      const target = relationship.targetAsset as AnyRecord;
                      return [
                        "Outgoing",
                        humanize(String(relationship.type)),
                        <Link to={`/assets/${target.id}`} className="font-medium text-brand-600 hover:underline">{String(target.hostname)}</Link>,
                        String((target.assetType as AnyRecord)?.name ?? "—"),
                        <StatusBadge status={relationship.verified ? "verified" : "inferred"} />,
                      ];
                    }),
                    ...(data.relationshipsIn ?? []).map((relationship) => {
                      const source = relationship.sourceAsset as AnyRecord;
                      return [
                        "Incoming",
                        humanize(String(relationship.type)),
                        <Link to={`/assets/${source.id}`} className="font-medium text-brand-600 hover:underline">{String(source.hostname)}</Link>,
                        String((source.assetType as AnyRecord)?.name ?? "—"),
                        <StatusBadge status={relationship.verified ? "verified" : "inferred"} />,
                      ];
                    }),
                  ]}
                  emptyMessage="No relationships recorded for this asset."
                />
              </SectionCard>
            </TabsContent>

            <TabsContent value="documents" className="mt-0">
              <SectionCard
                title="Linked documentation"
                description={`${data.documents?.length ?? 0} document(s)`}
                actions={
                  hasPermission("document:write") ? (
                    <Link to={`/documentation?new=1&assetId=${data.id}`} className="text-xs text-brand-600 hover:underline">
                      New document
                    </Link>
                  ) : null
                }
              >
                {(data.documents ?? []).length === 0 ? (
                  <p className="py-6 text-center text-xs text-slate-500">No documentation linked to this asset.</p>
                ) : (
                  <ul className="divide-y divide-slate-100">
                    {(data.documents ?? []).map((document) => (
                      <li key={String(document.id)} className="flex items-center justify-between py-2">
                        <Link to={`/documentation/${document.id}`} className="text-xs font-medium text-slate-800 hover:underline">
                          {String(document.title)}
                        </Link>
                        <span className="text-[11px] text-slate-400">{humanize(String(document.category))} · {formatDate(String(document.updatedAt))}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </SectionCard>
            </TabsContent>

            <TabsContent value="attachments" className="mt-0">
              <AssetAttachments assetId={data.id} canWrite={hasPermission("asset:write")} />
            </TabsContent>

            <TabsContent value="discovery" className="mt-0">
              <SectionCard title="Discovery history" description="Most recent synchronisation results for this asset">
                <SimpleTable
                  columns={["Job", "Source", "Action", "Message", "When"]}
                  rows={(data.discoveryResults ?? []).map((result) => {
                    const job = result.job as AnyRecord;
                    return [
                      <span className="font-mono text-[11px]">{String(job.id).slice(0, 8)}</span>,
                      humanize(String(job.source)),
                      <StatusBadge status={String(result.action)} label={humanize(String(result.action))} />,
                      String(result.message ?? "—"),
                      relativeTime(String(result.createdAt)),
                    ];
                  })}
                  emptyMessage="This asset has not been included in a discovery run yet."
                />
              </SectionCard>
            </TabsContent>

            <TabsContent value="audit" className="mt-0">
              <SectionCard title="Audit history" description="Who changed what, and when">
                {audit.isLoading ? (
                  <p className="py-6 text-center text-xs text-slate-500">Loading audit history…</p>
                ) : (
                  <SimpleTable
                    columns={["Action", "Actor", "Changes", "IP address", "When"]}
                    rows={(audit.data?.data ?? []).map((entry) => [
                      humanize(entry.action.replace(/\./g, "_")),
                      entry.actorEmail ?? "system",
                      <span className="font-mono text-[10px] text-slate-500">
                        {entry.changes ? JSON.stringify(entry.changes).slice(0, 120) : "—"}
                      </span>,
                      entry.ipAddress ?? "—",
                      formatDateTime(entry.createdAt),
                    ])}
                    emptyMessage="No audit entries recorded for this asset."
                  />
                )}
              </SectionCard>
            </TabsContent>
          </div>
        </Tabs>
      </div>

      <AssetFormModal open={editing} onOpenChange={setEditing} asset={data} onSaved={() => void queryClient.invalidateQueries({ queryKey: ["asset", id] })} />

      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title="Delete this asset?"
        description="The asset is soft-deleted and hidden from inventory. Linked records such as services and ports remain in the database for audit purposes."
        confirmLabel="Delete asset"
        destructive
        loading={deleteMutation.isPending}
        onConfirm={() => deleteMutation.mutate()}
      />
    </div>
  );
}

function SummaryTile({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-slate-200 px-2.5 py-2">
      <p className="text-[10px] font-medium uppercase tracking-wide text-slate-400">{label}</p>
      <p className="mt-0.5 text-sm font-semibold text-slate-900">{value}</p>
    </div>
  );
}

export function SimpleTable({
  columns,
  rows,
  emptyMessage,
}: {
  columns: string[];
  rows: Array<Array<React.ReactNode>>;
  emptyMessage: string;
}) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[640px] border-collapse text-sm">
        <thead>
          <tr className="table-header">
            {columns.map((column) => (
              <th key={column} className="px-2.5 py-2 font-semibold">
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td colSpan={columns.length} className="px-3 py-8 text-center text-xs text-slate-500">
                {emptyMessage}
              </td>
            </tr>
          ) : (
            rows.map((row, index) => (
              <tr key={index} className="hover:bg-slate-50/60">
                {row.map((cell, cellIndex) => (
                  <td key={cellIndex} className="border-b border-slate-100 px-2.5 py-2 text-xs text-slate-700">
                    {cell}
                  </td>
                ))}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}
