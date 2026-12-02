import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Layers, LayoutGrid, Link2, List, MoreHorizontal, Pencil, Plus, RefreshCw, Server, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { api, type ListResponse } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { cn, formatBytes, formatMemory, gbToMb, humanize, mbToGb } from "@/lib/utils";
import { formToPayload, payloadWithBooleans } from "@/lib/forms";
import { DataTable, TableFooter, type Column } from "@/components/shared/table";
import { PageHeader, ProgressBar, SectionCard, StatusBadge, SearchInput } from "@/components/shared/common";
import { ExportMenu } from "@/components/shared/export-menu";
import { Button, Checkbox, Field, Input } from "@/components/ui/primitives";
import { ConfirmDialog, Modal } from "@/components/ui/dialog";
import { NativeSelect } from "@/components/ui/select";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui/overlays";

/* -------------------------------------------------------------------------- */
/* Types                                                                      */
/* -------------------------------------------------------------------------- */

interface ManagerRow {
  id: string;
  name: string;
  endpoint: string;
  version: string | null;
  managementIp: string | null;
  connectionStatus: string;
  integration: { id: string; name: string } | null;
  _count?: { datacenters: number; hypervisors: number; virtualMachines: number; datastores: number };
}

interface DatacenterRow {
  id: string;
  name: string;
  moRefId: string | null;
  managerId: string;
  manager: { id: string; name: string; endpoint: string; connectionStatus: string } | null;
  _count?: { clusters: number };
}

interface ClusterRow {
  id: string;
  name: string;
  moRefId: string | null;
  haEnabled: boolean;
  drsEnabled: boolean;
  cpuCores: number | null;
  memoryMb: number | null;
  hostCount: number;
  datacenterId: string;
  datacenter: { id: string; name: string; manager: { id: string; name: string } | null } | null;
  _count?: { hypervisors: number; virtualMachines: number; datastores: number };
}

interface HostRow {
  id: string;
  assetId: string;
  version: string | null;
  buildNumber: string | null;
  connectionState: string;
  cpuModel: string | null;
  cpuCores: number | null;
  memoryMb: number | null;
  vmCount: number;
  moRefId: string | null;
  managerId: string | null;
  clusterId: string | null;
  asset: {
    id: string;
    hostname: string;
    displayName: string | null;
    status: string;
    primaryIp: string | null;
    managementIp: string | null;
    environment: { id: string; name: string } | null;
  };
  cluster: { id: string; name: string } | null;
  manager: { id: string; name: string } | null;
  _count?: { virtualMachines: number };
}

interface VmRow {
  id: string;
  assetId: string;
  vcpu: number | null;
  memoryMb: number | null;
  powerState: string;
  guestOs: string | null;
  guestOsVersion: string | null;
  provisionedDiskBytes: string | null;
  usedDiskBytes: string | null;
  biosUuid: string | null;
  instanceUuid: string | null;
  moRefId: string | null;
  toolsStatus: string | null;
  hypervisorId: string | null;
  clusterId: string | null;
  managerId: string | null;
  asset: {
    id: string;
    hostname: string;
    displayName: string | null;
    primaryIp: string | null;
    status: string;
    assetCode: string | null;
    assetCategory: string | null;
    environment: { id: string; name: string } | null;
  };
  hypervisor: { id: string; asset: { hostname: string } } | null;
  cluster: { id: string; name: string } | null;
  datastores: Array<{ datastore: { id: string; name: string } }>;
}

interface DatastoreRow {
  id: string;
  name: string;
  type: string | null;
  accessType: string | null;
  capacityBytes: string;
  usedBytes: string;
  freeBytes: string;
  usagePercent: number;
  moRefId: string | null;
  clusterId: string | null;
  managerId: string | null;
  assetId: string | null;
  cluster: { id: string; name: string } | null;
  manager: { id: string; name: string } | null;
  asset: { id: string; hostname: string } | null;
  _count?: { vms: number };
}

interface UnlinkedAsset {
  id: string;
  hostname: string;
  displayName: string | null;
  status: string;
  primaryIp: string | null;
  assetType: { name: string; category: string };
}

type ModalKind = "manager" | "datacenter" | "cluster" | "host" | "vm" | "datastore" | null;

const CONNECTION_STATES = ["connected", "disconnected", "not_responding", "unknown"];
const POWER_STATES = ["powered_on", "powered_off", "suspended", "unknown"];
const DATASTORE_TYPES = ["VMFS", "NFS", "vSAN", "VMFS-L", "VVOL", "other"];

const GB = 1024 ** 3;
const gbToBytes = (value: unknown): number | undefined => {
  if (value === undefined || value === null || value === "") return undefined;
  const numeric = Number(value);
  return Number.isFinite(numeric) ? Math.round(numeric * GB) : undefined;
};
const bytesToGb = (value: string | null | undefined): string =>
  value ? String(Math.round(Number(value) / GB)) : "";
/** Converts a GB form value into the MB value stored by the API; empty clears the field. */
const memoryGbToMb = (value: unknown): number | "" => {
  if (value === undefined || value === null || value === "") return "";
  const numeric = Number(value);
  return Number.isFinite(numeric) ? gbToMb(numeric) ?? "" : "";
};

export function VmwarePage() {
  const { hasPermission } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const canWrite = hasPermission("vmware:write");
  const canDelete = hasPermission("vmware:delete");

  const [tab, setTab] = useState("hosts");
  const [view, setView] = useState<"cards" | "list">("cards");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  const [modal, setModal] = useState<ModalKind>(null);
  const [editingHost, setEditingHost] = useState<HostRow | null>(null);
  const [editingVm, setEditingVm] = useState<VmRow | null>(null);
  const [editingCluster, setEditingCluster] = useState<ClusterRow | null>(null);
  const [editingDatacenter, setEditingDatacenter] = useState<DatacenterRow | null>(null);
  const [editingDatastore, setEditingDatastore] = useState<DatastoreRow | null>(null);
  const [editingManager, setEditingManager] = useState<ManagerRow | null>(null);
  const [presetAssetId, setPresetAssetId] = useState<string>("");

  const [deleteHost, setDeleteHost] = useState<HostRow | null>(null);
  const [deleteVm, setDeleteVm] = useState<VmRow | null>(null);
  const [deleteCluster, setDeleteCluster] = useState<ClusterRow | null>(null);
  const [deleteDatacenter, setDeleteDatacenter] = useState<DatacenterRow | null>(null);
  const [deleteDatastore, setDeleteDatastore] = useState<DatastoreRow | null>(null);
  const [deleteManager, setDeleteManager] = useState<ManagerRow | null>(null);
  const [deleteAssetToo, setDeleteAssetToo] = useState(false);

  const managers = useQuery({
    queryKey: ["vmware", "managers"],
    queryFn: () => api.get<{ data: ManagerRow[] }>("/vmware/managers"),
  });
  const datacenters = useQuery({
    queryKey: ["vmware", "datacenters"],
    queryFn: () => api.get<{ data: DatacenterRow[] }>("/vmware/datacenters"),
  });
  const clusters = useQuery({
    queryKey: ["vmware", "clusters"],
    queryFn: () => api.get<{ data: ClusterRow[] }>("/vmware/clusters"),
  });
  const hosts = useQuery({
    queryKey: ["vmware", "hosts"],
    queryFn: () => api.get<{ data: HostRow[] }>("/vmware/hosts"),
  });
  const datastores = useQuery({
    queryKey: ["vmware", "datastores"],
    queryFn: () => api.get<{ data: DatastoreRow[] }>("/vmware/datastores"),
  });
  const unlinked = useQuery({
    queryKey: ["vmware", "unlinked-assets"],
    queryFn: () => api.get<{ data: UnlinkedAsset[] }>("/vmware/unlinked-assets"),
  });
  const vms = useQuery({
    queryKey: ["vmware", "vms", q, page, pageSize],
    queryFn: () => api.get<ListResponse<VmRow>>("/vmware/virtual-machines", { page, pageSize, q: q || undefined }),
    enabled: tab === "virtual-machines",
  });

  const managerRows = managers.data?.data ?? [];
  const datacenterRows = datacenters.data?.data ?? [];
  const clusterRows = clusters.data?.data ?? [];
  const hostRows = hosts.data?.data ?? [];
  const datastoreRows = datastores.data?.data ?? [];
  const unlinkedRows = unlinked.data?.data ?? [];
  const unlinkedHosts = unlinkedRows.filter((asset) => asset.assetType.category === "hypervisor");
  const unlinkedVms = unlinkedRows.filter((asset) => asset.assetType.category === "virtual_machine");

  const refreshAll = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["vmware"] }),
      queryClient.invalidateQueries({ queryKey: ["assets"] }),
      queryClient.invalidateQueries({ queryKey: ["dashboard"] }),
    ]);
  };

  const closeModals = () => {
    setModal(null);
    setEditingHost(null);
    setEditingVm(null);
    setEditingCluster(null);
    setEditingDatacenter(null);
    setEditingDatastore(null);
    setEditingManager(null);
    setPresetAssetId("");
  };

  const removeRecord = useMutation({
    mutationFn: ({ path, deleteAsset }: { path: string; deleteAsset?: boolean }) =>
      api.delete(`${path}${deleteAsset ? "?deleteAsset=true" : ""}`),
    onSuccess: async () => {
      toast.success("VMware record deleted");
      setDeleteHost(null);
      setDeleteVm(null);
      setDeleteCluster(null);
      setDeleteDatacenter(null);
      setDeleteDatastore(null);
      setDeleteManager(null);
      setDeleteAssetToo(false);
      await refreshAll();
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const refreshQueries = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["vmware"] }),
      queryClient.invalidateQueries({ queryKey: ["assets"] }),
      queryClient.invalidateQueries({ queryKey: ["dashboard"] }),
    ]);
  };

  const switchTab = (value: string) => {
    setTab(value);
    setQ("");
    setPage(1);
  };

  const newButton = () => {
    if (!canWrite) return null;
    switch (tab) {
      case "hosts":
        return (
          <Button variant="primary" size="sm" onClick={() => { setPresetAssetId(""); setEditingHost(null); setModal("host"); }}>
            <Plus className="h-3.5 w-3.5" /> New ESXi host
          </Button>
        );
      case "virtual-machines":
        return (
          <Button variant="primary" size="sm" onClick={() => { setPresetAssetId(""); setEditingVm(null); setModal("vm"); }}>
            <Plus className="h-3.5 w-3.5" /> New virtual machine
          </Button>
        );
      case "clusters":
        return (
          <Button variant="primary" size="sm" onClick={() => { setEditingCluster(null); setModal("cluster"); }}>
            <Plus className="h-3.5 w-3.5" /> New cluster
          </Button>
        );
      case "datacenters":
        return (
          <Button variant="primary" size="sm" onClick={() => { setEditingDatacenter(null); setModal("datacenter"); }}>
            <Plus className="h-3.5 w-3.5" /> New datacenter
          </Button>
        );
      case "datastores":
        return (
          <Button variant="primary" size="sm" onClick={() => { setEditingDatastore(null); setModal("datastore"); }}>
            <Plus className="h-3.5 w-3.5" /> New datastore
          </Button>
        );
      case "managers":
        return (
          <Button variant="primary" size="sm" onClick={() => { setEditingManager(null); setModal("manager"); }}>
            <Plus className="h-3.5 w-3.5" /> New vCenter
          </Button>
        );
      default:
        return null;
    }
  };

  const actionMenu = (
    onEdit: (() => void) | null,
    onDelete: (() => void) | null,
    assetId?: string | null,
  ) => (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label="Actions">
          <MoreHorizontal className="h-4 w-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        {assetId ? (
          <DropdownMenuItem onSelect={() => navigate(`/assets/${assetId}`)}>Open asset</DropdownMenuItem>
        ) : null}
        {onEdit && canWrite ? (
          <DropdownMenuItem onSelect={onEdit}>
            <Pencil className="h-3.5 w-3.5" /> Edit
          </DropdownMenuItem>
        ) : null}
        {onDelete && canDelete ? (
          <DropdownMenuItem destructive onSelect={onDelete}>
            <Trash2 className="h-3.5 w-3.5" /> Delete
          </DropdownMenuItem>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );

  const vmColumns: Array<Column<VmRow>> = [
    {
      key: "name",
      header: "Virtual machine",
      render: (vm) => (
        <div>
          <Link to={`/assets/${vm.asset.id}`} className="font-medium text-slate-900 hover:text-brand-600 hover:underline">
            {vm.asset.displayName ?? vm.asset.hostname}
          </Link>
          <p className="text-[11px] text-slate-400">
            {vm.asset.hostname}
            {vm.asset.primaryIp ? ` · ${vm.asset.primaryIp}` : ""}
          </p>
        </div>
      ),
    },
    { key: "powerState", header: "Power", render: (vm) => <StatusBadge status={vm.powerState} /> },
    { key: "vcpu", header: "vCPU", align: "right", render: (vm) => <span className="text-xs text-slate-600">{vm.vcpu ?? "—"}</span> },
    {
      key: "memory",
      header: "Memory",
      align: "right",
      render: (vm) => <span className="text-xs text-slate-600">{formatMemory(vm.memoryMb)}</span>,
    },
    { key: "guestOs", header: "Guest OS", render: (vm) => <span className="text-xs text-slate-600">{vm.guestOs ?? "—"}</span> },
    {
      key: "host",
      header: "ESXi host",
      render: (vm) => <span className="text-xs text-slate-600">{vm.hypervisor?.asset.hostname ?? "—"}</span>,
    },
    { key: "cluster", header: "Cluster", render: (vm) => <span className="text-xs text-slate-600">{vm.cluster?.name ?? "—"}</span> },
    {
      key: "assetCode",
      header: "Code / Category",
      render: (vm) => (
        <div className="min-w-0">
          {vm.asset.assetCode ? (
            <span className="font-mono text-xs font-medium text-slate-800">{vm.asset.assetCode}</span>
          ) : (
            <span className="text-xs text-slate-400">—</span>
          )}
          {vm.asset.assetCategory ? <p className="truncate text-[11px] text-slate-500">{vm.asset.assetCategory}</p> : null}
        </div>
      ),
    },
    {
      key: "datastores",
      header: "Datastores",
      render: (vm) => (
        <span className="text-[11px] text-slate-500">{vm.datastores.map((entry) => entry.datastore.name).join(", ") || "—"}</span>
      ),
    },
    {
      key: "provisioned",
      header: "Provisioned",
      align: "right",
      render: (vm) => <span className="text-xs text-slate-600">{formatBytes(vm.provisionedDiskBytes)}</span>,
    },
    {
      key: "actions",
      header: "",
      align: "right",
      render: (vm) =>
        actionMenu(
          () => { setEditingVm(vm); setPresetAssetId(""); setModal("vm"); },
          () => { setDeleteVm(vm); setDeleteAssetToo(false); },
          vm.asset.id,
        ),
    },
  ];

  const hostColumns: Array<Column<HostRow>> = [
    {
      key: "hostname",
      header: "ESXi host",
      render: (host) => (
        <div className="min-w-0">
          <Link to={`/assets/${host.asset.id}`} className="block truncate font-medium text-slate-900 hover:text-brand-600 hover:underline">
            {host.asset.displayName ?? host.asset.hostname}
          </Link>
          <p className="truncate text-[11px] text-slate-400">{host.asset.hostname}</p>
        </div>
      ),
    },
    { key: "cluster", header: "Cluster", render: (host) => <span className="text-xs text-slate-600">{host.cluster?.name ?? "—"}</span> },
    { key: "manager", header: "vCenter", render: (host) => <span className="text-xs text-slate-600">{host.manager?.name ?? "—"}</span> },
    { key: "version", header: "Version", render: (host) => <span className="text-xs text-slate-600">{host.version ?? "—"}</span> },
    { key: "connectionState", header: "State", render: (host) => <StatusBadge status={host.connectionState} /> },
    { key: "cpuCores", header: "CPU cores", align: "right", render: (host) => <span className="text-xs text-slate-600">{host.cpuCores ?? "—"}</span> },
    { key: "memory", header: "Memory", align: "right", render: (host) => <span className="text-xs text-slate-600">{formatMemory(host.memoryMb)}</span> },
    { key: "vms", header: "VMs", align: "right", render: (host) => <span className="text-xs text-slate-600">{host._count?.virtualMachines ?? host.vmCount ?? 0}</span> },
    {
      key: "actions",
      header: "",
      align: "right",
      render: (host) =>
        actionMenu(
          () => { setEditingHost(host); setPresetAssetId(""); setModal("host"); },
          () => { setDeleteHost(host); setDeleteAssetToo(false); },
          host.asset.id,
        ),
    },
  ];

  const clusterColumns: Array<Column<ClusterRow>> = [
    { key: "name", header: "Cluster", render: (cluster) => <span className="font-medium text-slate-900">{cluster.name}</span> },
    {
      key: "datacenter",
      header: "Datacenter",
      render: (cluster) => <span className="text-xs text-slate-600">{cluster.datacenter?.name ?? "—"}</span>,
    },
    {
      key: "manager",
      header: "vCenter",
      render: (cluster) => <span className="text-xs text-slate-600">{cluster.datacenter?.manager?.name ?? "—"}</span>,
    },
    { key: "ha", header: "HA", render: (cluster) => <StatusBadge status={cluster.haEnabled ? "enabled" : "disabled"} label={cluster.haEnabled ? "Enabled" : "Disabled"} /> },
    { key: "drs", header: "DRS", render: (cluster) => <StatusBadge status={cluster.drsEnabled ? "enabled" : "disabled"} label={cluster.drsEnabled ? "Enabled" : "Disabled"} /> },
    { key: "hosts", header: "Hosts", align: "right", render: (cluster) => <span className="text-xs text-slate-600">{cluster._count?.hypervisors ?? cluster.hostCount ?? 0}</span> },
    { key: "vms", header: "VMs", align: "right", render: (cluster) => <span className="text-xs text-slate-600">{cluster._count?.virtualMachines ?? 0}</span> },
    { key: "datastores", header: "Datastores", align: "right", render: (cluster) => <span className="text-xs text-slate-600">{cluster._count?.datastores ?? 0}</span> },
    {
      key: "actions",
      header: "",
      align: "right",
      render: (cluster) =>
        actionMenu(
          () => { setEditingCluster(cluster); setModal("cluster"); },
          () => setDeleteCluster(cluster),
        ),
    },
  ];

  const managerColumns: Array<Column<ManagerRow>> = [
    {
      key: "name",
      header: "vCenter",
      render: (manager) => (
        <div className="min-w-0">
          <p className="truncate font-medium text-slate-900">{manager.name}</p>
          <p className="truncate text-[11px] text-slate-400">{manager.endpoint}</p>
        </div>
      ),
    },
    { key: "version", header: "Version", render: (manager) => <span className="text-xs text-slate-600">{manager.version ?? "—"}</span> },
    { key: "connectionStatus", header: "State", render: (manager) => <StatusBadge status={manager.connectionStatus} /> },
    { key: "datacenters", header: "Datacenters", align: "right", render: (manager) => <span className="text-xs text-slate-600">{manager._count?.datacenters ?? 0}</span> },
    { key: "hosts", header: "Hosts", align: "right", render: (manager) => <span className="text-xs text-slate-600">{manager._count?.hypervisors ?? 0}</span> },
    { key: "vms", header: "VMs", align: "right", render: (manager) => <span className="text-xs text-slate-600">{manager._count?.virtualMachines ?? 0}</span> },
    { key: "datastores", header: "Datastores", align: "right", render: (manager) => <span className="text-xs text-slate-600">{manager._count?.datastores ?? 0}</span> },
    {
      key: "actions",
      header: "",
      align: "right",
      render: (manager) =>
        actionMenu(
          () => { setEditingManager(manager); setModal("manager"); },
          () => setDeleteManager(manager),
        ),
    },
  ];

  const totalCapacity = datastoreRows.reduce((sum, store) => sum + Number(store.capacityBytes), 0);
  const usedCapacity = datastoreRows.reduce((sum, store) => sum + Number(store.usedBytes), 0);

  const exportTarget = (() => {
    switch (tab) {
      case "virtual-machines":
        return { path: "/export/vmware/virtual-machines", query: { q: q || undefined } };
      case "clusters":
        return { path: "/export/vmware/clusters", query: {} };
      case "datacenters":
        return { path: "/export/vmware/datacenters", query: {} };
      case "datastores":
        return { path: "/export/vmware/datastores", query: {} };
      case "managers":
        return { path: "/export/vmware/managers", query: {} };
      case "hosts":
      default:
        return { path: "/export/vmware/hosts", query: {} };
    }
  })();

  return (
    <div>
      <PageHeader
        title="VMware"
        description="vCenter, datacenter, cluster, ESXi host, virtual machine and datastore inventory. Records can be entered manually or synchronised by discovery."
        breadcrumbs={[{ label: "Inventory" }, { label: "VMware" }]}
        actions={
          <>
            <ViewToggle value={view} onChange={setView} />
            <ExportMenu path={exportTarget.path} query={exportTarget.query} />
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                void managers.refetch();
                void datacenters.refetch();
                void hosts.refetch();
                void clusters.refetch();
                void datastores.refetch();
                void vms.refetch();
                void unlinked.refetch();
              }}
            >
              <RefreshCw className="h-3.5 w-3.5" /> Refresh
            </Button>
            {newButton()}
          </>
        }
        meta={
          <>
            <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
              {managerRows.length} vCenter
            </span>
            <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
              {hostRows.length} hosts
            </span>
            <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
              {clusterRows.length} clusters
            </span>
            <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
              {formatBytes(totalCapacity)} capacity
            </span>
          </>
        }
      />

      <div className="mb-4 rounded-lg border border-blue-200 bg-blue-50/60 px-3 py-2 text-[11px] leading-5 text-blue-800">
        Records can be added manually here. Discovery adapters (Phase 3) will adopt manual entries by MoRef / BIOS UUID instead of
        duplicating them — a synchronisation never deletes an asset.
      </div>

      <Tabs value={tab} onValueChange={switchTab}>
        <TabsList>
          <TabsTrigger value="hosts">ESXi Hosts</TabsTrigger>
          <TabsTrigger value="virtual-machines">Virtual Machines</TabsTrigger>
          <TabsTrigger value="clusters">Clusters</TabsTrigger>
          <TabsTrigger value="datacenters">Datacenters</TabsTrigger>
          <TabsTrigger value="datastores">Datastores</TabsTrigger>
          <TabsTrigger value="managers">vCenter</TabsTrigger>
        </TabsList>

        {/* ---------------------------------------------------------------- */}
        {/* Hosts                                                            */}
        {/* ---------------------------------------------------------------- */}
        <TabsContent value="hosts" className="space-y-4">
          {unlinkedHosts.length > 0 && canWrite ? (
            <div className="rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2.5">
              <p className="text-xs font-semibold text-amber-900">
                {unlinkedHosts.length} hypervisor asset{unlinkedHosts.length === 1 ? "" : "s"} not registered as ESXi hosts
              </p>
              <p className="mt-0.5 text-[11px] text-amber-800">
                These assets were created from the general asset form. Register them to add VMware detail without duplicating the asset.
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {unlinkedHosts.slice(0, 8).map((asset) => (
                  <button
                    key={asset.id}
                    type="button"
                    className="flex items-center gap-1 rounded-md border border-amber-300 bg-white px-2 py-1 text-[11px] text-amber-900 hover:bg-amber-100"
                    onClick={() => {
                      setEditingHost(null);
                      setPresetAssetId(asset.id);
                      setModal("host");
                    }}
                  >
                    <Link2 className="h-3 w-3" /> {asset.hostname}
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          {view === "cards" ? (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {hostRows.map((host) => (
                <SectionCard
                  key={host.id}
                  title={
                    <span className="flex items-center gap-1.5">
                      <Link to={`/assets/${host.asset.id}`} className="hover:text-brand-600 hover:underline">
                        {host.asset.displayName ?? host.asset.hostname}
                      </Link>
                    </span>
                  }
                  description={`${host.cluster?.name ?? "Unclustered"}${host.manager ? ` · ${host.manager.name}` : ""}`}
                  actions={
                    <div className="flex items-center gap-1">
                      <StatusBadge status={host.connectionState} />
                      {actionMenu(
                        () => { setEditingHost(host); setPresetAssetId(""); setModal("host"); },
                        () => { setDeleteHost(host); setDeleteAssetToo(false); },
                        host.asset.id,
                      )}
                    </div>
                  }
                >
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <InfoField label="Version" value={host.version ?? "—"} />
                    <InfoField label="Build" value={host.buildNumber ?? "—"} />
                    <InfoField label="CPU cores" value={String(host.cpuCores ?? "—")} />
                    <InfoField label="Memory" value={formatMemory(host.memoryMb)} />
                    <InfoField label="Hosted VMs" value={String(host.vmCount ?? 0)} />
                    <InfoField label="MoRef" value={host.moRefId ?? "—"} />
                  </div>
                </SectionCard>
              ))}
              {hostRows.length === 0 ? (
                <p className="col-span-full rounded-lg border border-dashed border-slate-300 py-10 text-center text-xs text-slate-500">
                  No ESXi hosts recorded. Use “New ESXi host” to add one manually.
                </p>
              ) : null}
            </div>
          ) : (
            <DataTable
              columns={hostColumns}
              rows={hostRows}
              getRowId={(host) => host.id}
              loading={hosts.isLoading}
              error={hosts.error as Error | null}
              onRetry={() => void hosts.refetch()}
              emptyTitle="No ESXi hosts"
              emptyDescription="Add an ESXi host manually, register an existing hypervisor asset, or wait for a VMware synchronisation."
              emptyIcon={Server}
              emptyAction={
                canWrite ? (
                  <Button variant="primary" size="sm" onClick={() => { setPresetAssetId(""); setEditingHost(null); setModal("host"); }}>
                    <Plus className="h-3.5 w-3.5" /> New ESXi host
                  </Button>
                ) : undefined
              }
            />
          )}
        </TabsContent>

        {/* ---------------------------------------------------------------- */}
        {/* Virtual machines                                                 */}
        {/* ---------------------------------------------------------------- */}
        <TabsContent value="virtual-machines">
          {unlinkedVms.length > 0 && canWrite ? (
            <div className="mb-3 rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2.5">
              <p className="text-xs font-semibold text-amber-900">
                {unlinkedVms.length} virtual machine asset{unlinkedVms.length === 1 ? "" : "s"} without VMware detail
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {unlinkedVms.slice(0, 8).map((asset) => (
                  <button
                    key={asset.id}
                    type="button"
                    className="flex items-center gap-1 rounded-md border border-amber-300 bg-white px-2 py-1 text-[11px] text-amber-900 hover:bg-amber-100"
                    onClick={() => {
                      setEditingVm(null);
                      setPresetAssetId(asset.id);
                      setModal("vm");
                    }}
                  >
                    <Link2 className="h-3 w-3" /> {asset.hostname}
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          <div className="mb-3">
            <SearchInput
              value={q}
              onChange={(value) => { setQ(value); setPage(1); }}
              placeholder="Search VM name, guest OS, code, category or UUID…"
              className="w-full sm:w-80"
            />
          </div>
          {view === "cards" ? (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {(vms.data?.data ?? []).map((vm) => (
                <SectionCard
                  key={vm.id}
                  title={
                    <Link to={`/assets/${vm.asset.id}`} className="hover:text-brand-600 hover:underline">
                      {vm.asset.displayName ?? vm.asset.hostname}
                    </Link>
                  }
                  description={`${vm.guestOs ?? "Unknown guest OS"}${vm.cluster?.name ? ` · ${vm.cluster.name}` : ""}`}
                  actions={
                    <div className="flex items-center gap-1">
                      <StatusBadge status={vm.powerState} />
                      {actionMenu(
                        () => { setEditingVm(vm); setPresetAssetId(""); setModal("vm"); },
                        () => { setDeleteVm(vm); setDeleteAssetToo(false); },
                        vm.asset.id,
                      )}
                    </div>
                  }
                >
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <InfoField label="vCPU" value={String(vm.vcpu ?? "—")} />
                    <InfoField label="Memory" value={formatMemory(vm.memoryMb)} />
                    <InfoField label="ESXi host" value={vm.hypervisor?.asset.hostname ?? "—"} />
                    <InfoField label="Cluster" value={vm.cluster?.name ?? "—"} />
                    <InfoField label="Provisioned" value={formatBytes(vm.provisionedDiskBytes)} />
                    <InfoField label="Datastores" value={vm.datastores.map((entry) => entry.datastore.name).join(", ") || "—"} />
                    <InfoField label="Code" value={vm.asset.assetCode ?? "—"} />
                    <InfoField label="Category" value={vm.asset.assetCategory ?? "—"} />
                  </div>
                </SectionCard>
              ))}
              {(vms.data?.data ?? []).length === 0 ? (
                <p className="col-span-full rounded-lg border border-dashed border-slate-300 py-10 text-center text-xs text-slate-500">
                  No virtual machines found.
                </p>
              ) : null}
              {vms.data?.meta ? (
                <div className="col-span-full">
                  <TableFooter
                    page={vms.data.meta.page}
                    pageSize={vms.data.meta.pageSize}
                    total={vms.data.meta.total}
                    totalPages={vms.data.meta.totalPages}
                    onPageChange={setPage}
                    onPageSizeChange={(size) => { setPageSize(size); setPage(1); }}
                  />
                </div>
              ) : null}
            </div>
          ) : (
          <DataTable
            columns={vmColumns}
            rows={vms.data?.data ?? []}
            getRowId={(vm) => vm.id}
            loading={vms.isLoading}
            error={vms.error as Error | null}
            onRetry={() => void vms.refetch()}
            emptyTitle="No virtual machines"
            emptyDescription="Add a virtual machine manually, register an existing VM asset, or wait for a VMware synchronisation."
            emptyIcon={Server}
            emptyAction={
              canWrite ? (
                <Button variant="primary" size="sm" onClick={() => { setEditingVm(null); setPresetAssetId(""); setModal("vm"); }}>
                  <Plus className="h-3.5 w-3.5" /> New virtual machine
                </Button>
              ) : undefined
            }
            footer={
              vms.data?.meta ? (
                <TableFooter
                  page={vms.data.meta.page}
                  pageSize={vms.data.meta.pageSize}
                  total={vms.data.meta.total}
                  totalPages={vms.data.meta.totalPages}
                  onPageChange={setPage}
                  onPageSizeChange={(size) => { setPageSize(size); setPage(1); }}
                />
              ) : null
            }
          />
          )}
        </TabsContent>

        {/* ---------------------------------------------------------------- */}
        {/* Clusters                                                         */}
        {/* ---------------------------------------------------------------- */}
        <TabsContent value="clusters">
          {view === "cards" ? (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {clusterRows.map((cluster) => (
                <SectionCard
                  key={cluster.id}
                  title={cluster.name}
                  description={cluster.datacenter ? `${cluster.datacenter.name} · ${cluster.datacenter.manager?.name ?? "—"}` : "—"}
                  actions={actionMenu(
                    () => { setEditingCluster(cluster); setModal("cluster"); },
                    () => setDeleteCluster(cluster),
                  )}
                >
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <InfoField label="HA" value={cluster.haEnabled ? "Enabled" : "Disabled"} />
                    <InfoField label="DRS" value={cluster.drsEnabled ? "Enabled" : "Disabled"} />
                    <InfoField label="Hosts" value={String(cluster._count?.hypervisors ?? cluster.hostCount ?? 0)} />
                    <InfoField label="VMs" value={String(cluster._count?.virtualMachines ?? 0)} />
                    <InfoField label="Datastores" value={String(cluster._count?.datastores ?? 0)} />
                    <InfoField label="MoRef" value={cluster.moRefId ?? "—"} />
                  </div>
                </SectionCard>
              ))}
              {clusterRows.length === 0 ? (
                <p className="col-span-full rounded-lg border border-dashed border-slate-300 py-10 text-center text-xs text-slate-500">
                  No clusters recorded. Create a datacenter first, then add a cluster.
                </p>
              ) : null}
            </div>
          ) : (
            <DataTable
              columns={clusterColumns}
              rows={clusterRows}
              getRowId={(cluster) => cluster.id}
              loading={clusters.isLoading}
              error={clusters.error as Error | null}
              onRetry={() => void clusters.refetch()}
              emptyTitle="No clusters"
              emptyDescription="Create a datacenter first, then add a cluster."
              emptyIcon={Layers}
              emptyAction={
                canWrite ? (
                  <Button variant="primary" size="sm" onClick={() => { setEditingCluster(null); setModal("cluster"); }}>
                    <Plus className="h-3.5 w-3.5" /> New cluster
                  </Button>
                ) : undefined
              }
            />
          )}
        </TabsContent>

        {/* ---------------------------------------------------------------- */}
        {/* Datacenters                                                      */}
        {/* ---------------------------------------------------------------- */}
        <TabsContent value="datacenters">
          {view === "cards" ? (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {datacenterRows.map((datacenter) => (
                <SectionCard
                  key={datacenter.id}
                  title={datacenter.name}
                  description={datacenter.manager?.name ?? "—"}
                  actions={actionMenu(
                    () => { setEditingDatacenter(datacenter); setModal("datacenter"); },
                    () => setDeleteDatacenter(datacenter),
                  )}
                >
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <InfoField label="vCenter" value={datacenter.manager?.name ?? "—"} />
                    <InfoField label="Clusters" value={String(datacenter._count?.clusters ?? 0)} />
                    <InfoField label="MoRef" value={datacenter.moRefId ?? "—"} />
                    <InfoField label="Endpoint" value={datacenter.manager?.endpoint ?? "—"} />
                  </div>
                </SectionCard>
              ))}
              {datacenterRows.length === 0 ? (
                <p className="col-span-full rounded-lg border border-dashed border-slate-300 py-10 text-center text-xs text-slate-500">
                  No datacenters recorded. Create a vCenter first.
                </p>
              ) : null}
            </div>
          ) : (
            <div className="surface overflow-hidden">
              <table className="w-full min-w-[640px] text-sm">
                <thead>
                  <tr className="table-header">
                    {["Datacenter", "vCenter", "Clusters", "MoRef", ""].map((header) => (
                      <th key={header} className="px-3 py-2 font-semibold">{header}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {datacenterRows.map((datacenter) => (
                    <tr key={datacenter.id}>
                      <td className="border-b border-slate-100 px-3 py-2 text-xs font-medium text-slate-900">{datacenter.name}</td>
                      <td className="border-b border-slate-100 px-3 py-2 text-xs text-slate-600">{datacenter.manager?.name ?? "—"}</td>
                      <td className="border-b border-slate-100 px-3 py-2 text-xs text-slate-600">{datacenter._count?.clusters ?? 0}</td>
                      <td className="border-b border-slate-100 px-3 py-2 font-mono text-[11px] text-slate-500">{datacenter.moRefId ?? "—"}</td>
                      <td className="border-b border-slate-100 px-3 py-2 text-right">
                        {actionMenu(
                          () => { setEditingDatacenter(datacenter); setModal("datacenter"); },
                          () => setDeleteDatacenter(datacenter),
                        )}
                      </td>
                    </tr>
                  ))}
                  {datacenterRows.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-3 py-10 text-center text-xs text-slate-500">
                        No datacenters recorded. Create a vCenter first.
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
          )}
        </TabsContent>

        {/* ---------------------------------------------------------------- */}
        {/* Datastores                                                       */}
        {/* ---------------------------------------------------------------- */}
        <TabsContent value="datastores">
          {view === "cards" ? (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {datastoreRows.map((store) => (
                <SectionCard
                  key={store.id}
                  title={store.name}
                  description={`${store.type ?? "Datastore"}${store.cluster?.name ? ` · ${store.cluster.name}` : ""}`}
                  actions={actionMenu(
                    () => { setEditingDatastore(store); setModal("datastore"); },
                    () => setDeleteDatastore(store),
                  )}
                >
                  <div className="mb-3">
                    <div className="mb-1 flex justify-between text-[11px] text-slate-500">
                      <span>{formatBytes(store.usedBytes)} used</span>
                      <span>{formatBytes(store.capacityBytes)}</span>
                    </div>
                    <ProgressBar value={store.usagePercent} />
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <InfoField label="Free" value={formatBytes(store.freeBytes)} />
                    <InfoField label="VMs" value={String(store._count?.vms ?? 0)} />
                    <InfoField label="vCenter" value={store.manager?.name ?? "—"} />
                    <InfoField label="MoRef" value={store.moRefId ?? "—"} />
                  </div>
                </SectionCard>
              ))}
              {datastoreRows.length === 0 ? (
                <p className="col-span-full rounded-lg border border-dashed border-slate-300 py-10 text-center text-xs text-slate-500">
                  No datastores recorded.
                </p>
              ) : null}
            </div>
          ) : (
            <div className="surface overflow-hidden">
              <table className="w-full min-w-[960px] text-sm">
                <thead>
                  <tr className="table-header">
                    {["Datastore", "Type", "Cluster", "vCenter", "Capacity", "Used", "Free", "Utilisation", "VMs", ""].map((header) => (
                      <th key={header} className="px-3 py-2 font-semibold">{header}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {datastoreRows.map((store) => (
                    <tr key={store.id}>
                      <td className="border-b border-slate-100 px-3 py-2 text-xs font-medium text-slate-900">{store.name}</td>
                      <td className="border-b border-slate-100 px-3 py-2 text-xs text-slate-600">{store.type ?? "—"}</td>
                      <td className="border-b border-slate-100 px-3 py-2 text-xs text-slate-600">{store.cluster?.name ?? "—"}</td>
                      <td className="border-b border-slate-100 px-3 py-2 text-xs text-slate-600">{store.manager?.name ?? "—"}</td>
                      <td className="border-b border-slate-100 px-3 py-2 text-xs text-slate-600">{formatBytes(store.capacityBytes)}</td>
                      <td className="border-b border-slate-100 px-3 py-2 text-xs text-slate-600">{formatBytes(store.usedBytes)}</td>
                      <td className="border-b border-slate-100 px-3 py-2 text-xs text-slate-600">{formatBytes(store.freeBytes)}</td>
                      <td className="w-44 border-b border-slate-100 px-3 py-2"><ProgressBar value={store.usagePercent} /></td>
                      <td className="border-b border-slate-100 px-3 py-2 text-xs text-slate-600">{store._count?.vms ?? 0}</td>
                      <td className="border-b border-slate-100 px-3 py-2 text-right">
                        {actionMenu(
                          () => { setEditingDatastore(store); setModal("datastore"); },
                          () => setDeleteDatastore(store),
                        )}
                      </td>
                    </tr>
                  ))}
                  {datastoreRows.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="px-3 py-10 text-center text-xs text-slate-500">
                        No datastores recorded.
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
          )}
          <p className="mt-2 flex items-center gap-1.5 text-[11px] text-slate-400">
            <Layers className="h-3 w-3" /> {formatBytes(usedCapacity)} used of {formatBytes(totalCapacity)} across {datastoreRows.length} datastore(s).
          </p>
        </TabsContent>

        {/* ---------------------------------------------------------------- */}
        {/* vCenter                                                          */}
        {/* ---------------------------------------------------------------- */}
        <TabsContent value="managers">
          {view === "cards" ? (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {managerRows.map((manager) => (
                <SectionCard
                  key={manager.id}
                  title={manager.name}
                  description={manager.endpoint}
                  actions={
                    <div className="flex items-center gap-1">
                      <StatusBadge status={manager.connectionStatus} />
                      {actionMenu(
                        () => { setEditingManager(manager); setModal("manager"); },
                        () => setDeleteManager(manager),
                      )}
                    </div>
                  }
                >
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <InfoField label="Version" value={manager.version ?? "—"} />
                    <InfoField label="Management IP" value={manager.managementIp ?? "—"} />
                    <InfoField label="Datacenters" value={String(manager._count?.datacenters ?? 0)} />
                    <InfoField label="Hosts" value={String(manager._count?.hypervisors ?? 0)} />
                    <InfoField label="VMs" value={String(manager._count?.virtualMachines ?? 0)} />
                    <InfoField label="Datastores" value={String(manager._count?.datastores ?? 0)} />
                  </div>
                </SectionCard>
              ))}
              {managerRows.length === 0 ? (
                <p className="col-span-full rounded-lg border border-dashed border-slate-300 py-10 text-center text-xs text-slate-500">
                  No vCenter endpoints recorded. Use “New vCenter” to add one.
                </p>
              ) : null}
            </div>
          ) : (
            <DataTable
              columns={managerColumns}
              rows={managerRows}
              getRowId={(manager) => manager.id}
              loading={managers.isLoading}
              error={managers.error as Error | null}
              onRetry={() => void managers.refetch()}
              emptyTitle="No vCenter endpoints"
              emptyDescription="Use “New vCenter” to add one."
              emptyIcon={Layers}
              emptyAction={
                canWrite ? (
                  <Button variant="primary" size="sm" onClick={() => { setEditingManager(null); setModal("manager"); }}>
                    <Plus className="h-3.5 w-3.5" /> New vCenter
                  </Button>
                ) : undefined
              }
            />
          )}
        </TabsContent>
      </Tabs>

      {/* ------------------------------------------------------------------ */}
      {/* Forms                                                              */}
      {/* ------------------------------------------------------------------ */}

      <ManagerModal
        open={modal === "manager"}
        manager={editingManager}
        onClose={closeModals}
        onSaved={async () => { closeModals(); await refreshQueries(); }}
      />

      <DatacenterModal
        open={modal === "datacenter"}
        datacenter={editingDatacenter}
        managers={managerRows}
        onClose={closeModals}
        onSaved={async () => { closeModals(); await refreshQueries(); }}
      />

      <ClusterModal
        open={modal === "cluster"}
        cluster={editingCluster}
        datacenters={datacenterRows}
        onClose={closeModals}
        onSaved={async () => { closeModals(); await refreshQueries(); }}
      />

      <HostModal
        key={`host-${editingHost?.id ?? presetAssetId ?? "new"}`}
        open={modal === "host"}
        host={editingHost}
        presetAssetId={presetAssetId}
        unlinkedHosts={unlinkedHosts}
        clusters={clusterRows}
        managers={managerRows}
        onClose={closeModals}
        onSaved={async () => { closeModals(); await refreshQueries(); }}
      />

      <VmModal
        key={`vm-${editingVm?.id ?? presetAssetId ?? "new"}`}
        open={modal === "vm"}
        vm={editingVm}
        presetAssetId={presetAssetId}
        unlinkedVms={unlinkedVms}
        hosts={hostRows}
        clusters={clusterRows}
        managers={managerRows}
        datastores={datastoreRows}
        onClose={closeModals}
        onSaved={async () => { closeModals(); await refreshQueries(); }}
      />

      <DatastoreModal
        open={modal === "datastore"}
        datastore={editingDatastore}
        clusters={clusterRows}
        managers={managerRows}
        onClose={closeModals}
        onSaved={async () => { closeModals(); await refreshQueries(); }}
      />

      {/* ------------------------------------------------------------------ */}
      {/* Delete confirmations                                               */}
      {/* ------------------------------------------------------------------ */}

      <ConfirmDialog
        open={Boolean(deleteHost)}
        onOpenChange={(open) => { if (!open) { setDeleteHost(null); setDeleteAssetToo(false); } }}
        title="Delete this ESXi host?"
        description={
          deleteHost
            ? `${deleteHost.asset.displayName ?? deleteHost.asset.hostname} will be removed from the VMware inventory. Its asset record is kept unless you choose to delete it too.`
            : ""
        }
        confirmLabel="Delete host"
        destructive
        loading={removeRecord.isPending}
        onConfirm={() => deleteHost && removeRecord.mutate({ path: `/vmware/hosts/${deleteHost.id}`, deleteAsset: deleteAssetToo })}
      >
        <label className="flex items-center gap-2 text-xs text-slate-600">
          <Checkbox checked={deleteAssetToo} onCheckedChange={(checked) => setDeleteAssetToo(checked === true)} />
          Also delete the linked asset
        </label>
      </ConfirmDialog>

      <ConfirmDialog
        open={Boolean(deleteVm)}
        onOpenChange={(open) => { if (!open) { setDeleteVm(null); setDeleteAssetToo(false); } }}
        title="Delete this virtual machine?"
        description={
          deleteVm
            ? `${deleteVm.asset.displayName ?? deleteVm.asset.hostname} will be removed from the VMware inventory. Its asset record is kept unless you choose to delete it too.`
            : ""
        }
        confirmLabel="Delete VM"
        destructive
        loading={removeRecord.isPending}
        onConfirm={() => deleteVm && removeRecord.mutate({ path: `/vmware/virtual-machines/${deleteVm.id}`, deleteAsset: deleteAssetToo })}
      >
        <label className="flex items-center gap-2 text-xs text-slate-600">
          <Checkbox checked={deleteAssetToo} onCheckedChange={(checked) => setDeleteAssetToo(checked === true)} />
          Also delete the linked asset
        </label>
      </ConfirmDialog>

      <ConfirmDialog
        open={Boolean(deleteCluster)}
        onOpenChange={(open) => !open && setDeleteCluster(null)}
        title="Delete this cluster?"
        description="Clusters with hosts, virtual machines or datastores cannot be deleted."
        confirmLabel="Delete cluster"
        destructive
        loading={removeRecord.isPending}
        onConfirm={() => deleteCluster && removeRecord.mutate({ path: `/vmware/clusters/${deleteCluster.id}` })}
      />

      <ConfirmDialog
        open={Boolean(deleteDatacenter)}
        onOpenChange={(open) => !open && setDeleteDatacenter(null)}
        title="Delete this datacenter?"
        description="Datacenters that still contain clusters cannot be deleted."
        confirmLabel="Delete datacenter"
        destructive
        loading={removeRecord.isPending}
        onConfirm={() => deleteDatacenter && removeRecord.mutate({ path: `/vmware/datacenters/${deleteDatacenter.id}` })}
      />

      <ConfirmDialog
        open={Boolean(deleteDatastore)}
        onOpenChange={(open) => !open && setDeleteDatastore(null)}
        title="Delete this datastore?"
        description="Datastores with attached virtual machines cannot be deleted."
        confirmLabel="Delete datastore"
        destructive
        loading={removeRecord.isPending}
        onConfirm={() => deleteDatastore && removeRecord.mutate({ path: `/vmware/datastores/${deleteDatastore.id}` })}
      />

      <ConfirmDialog
        open={Boolean(deleteManager)}
        onOpenChange={(open) => !open && setDeleteManager(null)}
        title="Delete this vCenter?"
        description="Remove its datacenters, hosts, virtual machines and datastores first."
        confirmLabel="Delete vCenter"
        destructive
        loading={removeRecord.isPending}
        onConfirm={() => deleteManager && removeRecord.mutate({ path: `/vmware/managers/${deleteManager.id}` })}
      />
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Shared form helpers                                                        */
/* -------------------------------------------------------------------------- */

function ViewToggle({
  value,
  onChange,
}: {
  value: "cards" | "list";
  onChange: (value: "cards" | "list") => void;
}) {
  return (
    <div className="inline-flex items-center rounded-lg border border-slate-200 bg-white p-0.5" role="group" aria-label="VMware layout">
      <button
        type="button"
        onClick={() => onChange("cards")}
        aria-pressed={value === "cards"}
        title="Card view"
        className={cn(
          "inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs font-medium transition-colors",
          value === "cards" ? "bg-slate-900 text-white" : "text-slate-500 hover:bg-slate-100 hover:text-slate-800",
        )}
      >
        <LayoutGrid className="h-3.5 w-3.5" />
        Cards
      </button>
      <button
        type="button"
        onClick={() => onChange("list")}
        aria-pressed={value === "list"}
        title="List view"
        className={cn(
          "inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs font-medium transition-colors",
          value === "list" ? "bg-slate-900 text-white" : "text-slate-500 hover:bg-slate-100 hover:text-slate-800",
        )}
      >
        <List className="h-3.5 w-3.5" />
        List
      </button>
    </div>
  );
}


function useEntityForm(onSaved: () => Promise<void> | void) {
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (
    event: React.FormEvent<HTMLFormElement>,
    options: { path: string; editing: boolean; booleanFields?: string[]; transform?: (payload: Record<string, unknown>) => void },
  ) => {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    const form = event.currentTarget;
    const payload = options.booleanFields?.length
      ? payloadWithBooleans(form, options.booleanFields)
      : formToPayload(form);
    options.transform?.(payload);
    try {
      if (options.editing) await api.patch(options.path, payload);
      else await api.post(options.path, payload);
      toast.success(options.editing ? "Saved" : "Created");
      await onSaved();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Unable to save");
    } finally {
      setSubmitting(false);
    }
  };

  return { submitting, error, submit, setError };
}

function FormFooter({
  onClose,
  formId,
  editing,
  submitting,
  label,
}: {
  onClose: () => void;
  formId: string;
  editing: boolean;
  submitting: boolean;
  label: string;
}) {
  return (
    <>
      <Button variant="outline" type="button" onClick={onClose}>Cancel</Button>
      <Button variant="primary" type="submit" form={formId} loading={submitting}>
        {editing ? "Save changes" : label}
      </Button>
    </>
  );
}

function ErrorBanner({ message }: { message: string | null }) {
  if (!message) return null;
  return <p className="rounded bg-red-50 px-3 py-2 text-xs text-red-700">{message}</p>;
}

/* -------------------------------------------------------------------------- */
/* vCenter                                                                    */
/* -------------------------------------------------------------------------- */

function ManagerModal({
  open,
  manager,
  onClose,
  onSaved,
}: {
  open: boolean;
  manager: ManagerRow | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const { submitting, error, submit } = useEntityForm(onSaved);

  return (
    <Modal
      open={open}
      onOpenChange={(value) => !value && onClose()}
      title={manager ? `Edit ${manager.name}` : "New vCenter"}
      description="The endpoint is the vCenter base URL. Credentials are attached separately from the integrations module."
      footer={<FormFooter onClose={onClose} formId="vmware-manager-form" editing={Boolean(manager)} submitting={submitting} label="Create vCenter" />}
    >
      <form
        id="vmware-manager-form"
        onSubmit={(event) =>
          submit(event, { path: manager ? `/vmware/managers/${manager.id}` : "/vmware/managers", editing: Boolean(manager) })
        }
        className="space-y-3"
      >
        <ErrorBanner message={error} />
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Name" required>
            <Input name="name" required defaultValue={manager?.name ?? ""} placeholder="vcenter-prod" />
          </Field>
          <Field label="Version">
            <Input name="version" defaultValue={manager?.version ?? ""} placeholder="8.0.3" />
          </Field>
          <Field label="Endpoint" required className="sm:col-span-2">
            <Input name="endpoint" type="url" required defaultValue={manager?.endpoint ?? ""} placeholder="https://vcenter.example.com" />
          </Field>
          <Field label="Management IP">
            <Input name="managementIp" defaultValue={manager?.managementIp ?? ""} placeholder="10.10.10.20" />
          </Field>
          <Field label="Connection state">
            <NativeSelect name="connectionStatus" defaultValue={manager?.connectionStatus ?? "unknown"}>
              {CONNECTION_STATES.map((value) => <option key={value} value={value}>{humanize(value)}</option>)}
            </NativeSelect>
          </Field>
        </div>
      </form>
    </Modal>
  );
}

/* -------------------------------------------------------------------------- */
/* Datacenter                                                                 */
/* -------------------------------------------------------------------------- */

function DatacenterModal({
  open,
  datacenter,
  managers,
  onClose,
  onSaved,
}: {
  open: boolean;
  datacenter: DatacenterRow | null;
  managers: ManagerRow[];
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const { submitting, error, submit } = useEntityForm(onSaved);

  return (
    <Modal
      open={open}
      onOpenChange={(value) => !value && onClose()}
      title={datacenter ? `Edit ${datacenter.name}` : "New datacenter"}
      description="Datacenters group clusters inside a vCenter."
      footer={<FormFooter onClose={onClose} formId="vmware-datacenter-form" editing={Boolean(datacenter)} submitting={submitting} label="Create datacenter" />}
    >
      <form
        id="vmware-datacenter-form"
        onSubmit={(event) =>
          submit(event, {
            path: datacenter ? `/vmware/datacenters/${datacenter.id}` : "/vmware/datacenters",
            editing: Boolean(datacenter),
          })
        }
        className="space-y-3"
      >
        <ErrorBanner message={error} />
        {!datacenter ? (
          <Field label="vCenter" required>
            <NativeSelect name="managerId" required defaultValue={managers[0]?.id ?? ""}>
              {managers.length === 0 ? <option value="">Create a vCenter first</option> : null}
              {managers.map((manager) => (
                <option key={manager.id} value={manager.id}>{manager.name}</option>
              ))}
            </NativeSelect>
          </Field>
        ) : null}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Name" required>
            <Input name="name" required defaultValue={datacenter?.name ?? ""} placeholder="DC1" />
          </Field>
          <Field label="MoRef ID" hint="Optional managed-object reference from vCenter">
            <Input name="moRefId" defaultValue={datacenter?.moRefId ?? ""} placeholder="datacenter-1" />
          </Field>
        </div>
      </form>
    </Modal>
  );
}

/* -------------------------------------------------------------------------- */
/* Cluster                                                                    */
/* -------------------------------------------------------------------------- */

function ClusterModal({
  open,
  cluster,
  datacenters,
  onClose,
  onSaved,
}: {
  open: boolean;
  cluster: ClusterRow | null;
  datacenters: DatacenterRow[];
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const { submitting, error, submit } = useEntityForm(onSaved);

  return (
    <Modal
      open={open}
      onOpenChange={(value) => !value && onClose()}
      title={cluster ? `Edit ${cluster.name}` : "New cluster"}
      description="Clusters group ESXi hosts and their virtual machines."
      footer={<FormFooter onClose={onClose} formId="vmware-cluster-form" editing={Boolean(cluster)} submitting={submitting} label="Create cluster" />}
    >
      <form
        id="vmware-cluster-form"
        onSubmit={(event) =>
          submit(event, {
            path: cluster ? `/vmware/clusters/${cluster.id}` : "/vmware/clusters",
            editing: Boolean(cluster),
            booleanFields: ["haEnabled", "drsEnabled"],
            transform: (payload) => {
              payload.memoryMb = memoryGbToMb(payload.memoryGb);
              delete payload.memoryGb;
            },
          })
        }
        className="space-y-3"
      >
        <ErrorBanner message={error} />
        {!cluster ? (
          <Field label="Datacenter" required>
            <NativeSelect name="datacenterId" required defaultValue={datacenters[0]?.id ?? ""}>
              {datacenters.length === 0 ? <option value="">Create a datacenter first</option> : null}
              {datacenters.map((datacenter) => (
                <option key={datacenter.id} value={datacenter.id}>
                  {datacenter.manager?.name ? `${datacenter.manager.name} · ${datacenter.name}` : datacenter.name}
                </option>
              ))}
            </NativeSelect>
          </Field>
        ) : null}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Name" required>
            <Input name="name" required defaultValue={cluster?.name ?? ""} placeholder="PROD-CLUSTER-01" />
          </Field>
          <Field label="MoRef ID">
            <Input name="moRefId" defaultValue={cluster?.moRefId ?? ""} placeholder="domain-c1" />
          </Field>
          <Field label="CPU cores">
            <Input name="cpuCores" type="number" min={0} defaultValue={cluster?.cpuCores ?? ""} />
          </Field>
          <Field label="Memory (GB)">
            <Input name="memoryGb" type="number" min={0} step="0.5" defaultValue={mbToGb(cluster?.memoryMb) ?? ""} />
          </Field>
        </div>
        <div className="flex flex-wrap gap-4 text-xs text-slate-600">
          <label className="flex items-center gap-1.5">
            <input type="checkbox" name="haEnabled" defaultChecked={cluster?.haEnabled ?? false} className="h-3.5 w-3.5 rounded border-slate-300" /> HA enabled
          </label>
          <label className="flex items-center gap-1.5">
            <input type="checkbox" name="drsEnabled" defaultChecked={cluster?.drsEnabled ?? false} className="h-3.5 w-3.5 rounded border-slate-300" /> DRS enabled
          </label>
        </div>
      </form>
    </Modal>
  );
}

/* -------------------------------------------------------------------------- */
/* ESXi host                                                                  */
/* -------------------------------------------------------------------------- */

function HostModal({
  open,
  host,
  presetAssetId,
  unlinkedHosts,
  clusters,
  managers,
  onClose,
  onSaved,
}: {
  open: boolean;
  host: HostRow | null;
  presetAssetId: string;
  unlinkedHosts: UnlinkedAsset[];
  clusters: ClusterRow[];
  managers: ManagerRow[];
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const { submitting, error, submit } = useEntityForm(onSaved);
  const [assetMode, setAssetMode] = useState<"new" | "existing">(presetAssetId ? "existing" : "new");

  const candidates = unlinkedHosts.filter((asset) => !host || asset.id !== host.assetId);

  return (
    <Modal
      open={open}
      onOpenChange={(value) => !value && onClose()}
      title={host ? `Edit ${host.asset.displayName ?? host.asset.hostname}` : "New ESXi host"}
      description="Hosts are assets. Link an existing hypervisor asset or create one from the hostname."
      size="lg"
      footer={<FormFooter onClose={onClose} formId="vmware-host-form" editing={Boolean(host)} submitting={submitting} label="Create host" />}
    >
      <form
        id="vmware-host-form"
        onSubmit={(event) =>
          submit(event, {
            path: host ? `/vmware/hosts/${host.id}` : "/vmware/hosts",
            editing: Boolean(host),
            transform: (payload) => {
              if (assetMode === "new") delete payload.assetId;
              payload.memoryMb = memoryGbToMb(payload.memoryGb);
              delete payload.memoryGb;
            },
          })
        }
        className="space-y-4"
      >
        <ErrorBanner message={error} />

        <section>
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">Asset</h3>
          {host ? (
            <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
              Linked asset: <span className="font-medium text-slate-800">{host.asset.hostname}</span> — managed from the asset record.
            </p>
          ) : (
            <>
              <div className="mb-2 flex gap-1">
                <Button type="button" size="xs" variant={assetMode === "new" ? "primary" : "outline"} onClick={() => setAssetMode("new")}>
                  Create asset from hostname
                </Button>
                <Button type="button" size="xs" variant={assetMode === "existing" ? "primary" : "outline"} onClick={() => setAssetMode("existing")}>
                  Link existing asset
                </Button>
              </div>
              {assetMode === "new" ? (
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Hostname" required className="sm:col-span-2">
                    <Input name="hostname" required placeholder="esxi-prod-01.example.com" />
                  </Field>
                  <Field label="Management IP">
                    <Input name="managementIp" placeholder="10.10.20.11" />
                  </Field>
                  <Field label="Display name">
                    <Input name="displayName" placeholder="ESXi Production 01" />
                  </Field>
                </div>
              ) : (
                <Field label="Hypervisor asset" required hint="Only assets not already registered as a host are listed.">
                  <NativeSelect name="assetId" required defaultValue={presetAssetId || candidates[0]?.id || ""}>
                    {candidates.length === 0 ? <option value="">No unlinked hypervisor assets</option> : null}
                    {candidates.map((asset) => (
                      <option key={asset.id} value={asset.id}>{asset.hostname}</option>
                    ))}
                  </NativeSelect>
                </Field>
              )}
            </>
          )}
        </section>

        <section>
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">Placement</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Cluster">
              <NativeSelect name="clusterId" defaultValue={host?.clusterId ?? ""}>
                <option value="">Unclustered</option>
                {clusters.map((cluster) => (
                  <option key={cluster.id} value={cluster.id}>{cluster.name}</option>
                ))}
              </NativeSelect>
            </Field>
            <Field label="vCenter">
              <NativeSelect name="managerId" defaultValue={host?.managerId ?? ""}>
                <option value="">Not linked</option>
                {managers.map((manager) => (
                  <option key={manager.id} value={manager.id}>{manager.name}</option>
                ))}
              </NativeSelect>
            </Field>
          </div>
        </section>

        <section>
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">Host details</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="ESXi version">
              <Input name="version" defaultValue={host?.version ?? ""} placeholder="8.0.3" />
            </Field>
            <Field label="Build number">
              <Input name="buildNumber" defaultValue={host?.buildNumber ?? ""} placeholder="24022510" />
            </Field>
            <Field label="CPU model">
              <Input name="cpuModel" defaultValue={host?.cpuModel ?? ""} placeholder="Intel Xeon Gold 6448Y" />
            </Field>
            <Field label="CPU cores">
              <Input name="cpuCores" type="number" min={0} defaultValue={host?.cpuCores ?? ""} />
            </Field>
            <Field label="Memory (GB)">
              <Input name="memoryGb" type="number" min={0} step="0.5" defaultValue={mbToGb(host?.memoryMb) ?? ""} />
            </Field>
            <Field label="Connection state">
              <NativeSelect name="connectionState" defaultValue={host?.connectionState ?? "unknown"}>
                {CONNECTION_STATES.map((value) => <option key={value} value={value}>{humanize(value)}</option>)}
              </NativeSelect>
            </Field>
            <Field label="MoRef ID" className="sm:col-span-2">
              <Input name="moRefId" defaultValue={host?.moRefId ?? ""} placeholder="host-11" />
            </Field>
          </div>
        </section>
      </form>
    </Modal>
  );
}

/* -------------------------------------------------------------------------- */
/* Virtual machine                                                            */
/* -------------------------------------------------------------------------- */

function VmModal({
  open,
  vm,
  presetAssetId,
  unlinkedVms,
  hosts,
  clusters,
  managers,
  datastores,
  onClose,
  onSaved,
}: {
  open: boolean;
  vm: VmRow | null;
  presetAssetId: string;
  unlinkedVms: UnlinkedAsset[];
  hosts: HostRow[];
  clusters: ClusterRow[];
  managers: ManagerRow[];
  datastores: DatastoreRow[];
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const { submitting, error, submit } = useEntityForm(onSaved);
  const [assetMode, setAssetMode] = useState<"new" | "existing">(presetAssetId ? "existing" : "new");
  const candidates = unlinkedVms.filter((asset) => !vm || asset.id !== vm.assetId);
  const selectedDatastores = new Set((vm?.datastores ?? []).map((entry) => entry.datastore.id));

  return (
    <Modal
      open={open}
      onOpenChange={(value) => !value && onClose()}
      title={vm ? `Edit ${vm.asset.displayName ?? vm.asset.hostname}` : "New virtual machine"}
      description="Virtual machines are assets. Link an existing VM asset or create one from the hostname."
      size="lg"
      footer={<FormFooter onClose={onClose} formId="vmware-vm-form" editing={Boolean(vm)} submitting={submitting} label="Create virtual machine" />}
    >
      <form
        id="vmware-vm-form"
        onSubmit={(event) =>
          submit(event, {
            path: vm ? `/vmware/virtual-machines/${vm.id}` : "/vmware/virtual-machines",
            editing: Boolean(vm),
            transform: (payload) => {
              if (assetMode === "new") delete payload.assetId;
              payload.memoryMb = memoryGbToMb(payload.memoryGb);
              delete payload.memoryGb;
              payload.datastoreIds = Array.from(
                event.currentTarget.querySelectorAll<HTMLInputElement>('input[name="datastoreIds"]:checked'),
              ).map((input) => input.value);
            },
          })
        }
        className="space-y-4"
      >
        <ErrorBanner message={error} />

        <section>
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">Asset</h3>
          {vm ? (
            <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
              Linked asset: <span className="font-medium text-slate-800">{vm.asset.hostname}</span>
            </p>
          ) : (
            <>
              <div className="mb-2 flex gap-1">
                <Button type="button" size="xs" variant={assetMode === "new" ? "primary" : "outline"} onClick={() => setAssetMode("new")}>
                  Create asset from hostname
                </Button>
                <Button type="button" size="xs" variant={assetMode === "existing" ? "primary" : "outline"} onClick={() => setAssetMode("existing")}>
                  Link existing asset
                </Button>
              </div>
              {assetMode === "new" ? (
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Hostname" required className="sm:col-span-2">
                    <Input name="hostname" required placeholder="vm-app-01.example.com" />
                  </Field>
                  <Field label="Management IP">
                    <Input name="managementIp" placeholder="10.10.30.21" />
                  </Field>
                  <Field label="Display name">
                    <Input name="displayName" placeholder="Payroll App Server 01" />
                  </Field>
                </div>
              ) : (
                <Field label="Virtual machine asset" required hint="Only assets not already registered as a VM are listed.">
                  <NativeSelect name="assetId" required defaultValue={presetAssetId || candidates[0]?.id || ""}>
                    {candidates.length === 0 ? <option value="">No unlinked VM assets</option> : null}
                    {candidates.map((asset) => (
                      <option key={asset.id} value={asset.id}>{asset.hostname}</option>
                    ))}
                  </NativeSelect>
                </Field>
              )}
            </>
          )}
        </section>

        <section>
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">Classification</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Code" hint="Searchable short code, e.g. LCS">
              <Input name="assetCode" defaultValue={vm?.asset.assetCode ?? ""} placeholder="LCS" />
            </Field>
            <Field label="Category" hint="Searchable grouping label">
              <Input name="assetCategory" defaultValue={vm?.asset.assetCategory ?? ""} placeholder="Line of Business" />
            </Field>
          </div>
        </section>

        <section>
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">Placement</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="ESXi host">
              <NativeSelect name="hypervisorId" defaultValue={vm?.hypervisorId ?? ""}>
                <option value="">Unassigned</option>
                {hosts.map((host) => (
                  <option key={host.id} value={host.id}>{host.asset.hostname}</option>
                ))}
              </NativeSelect>
            </Field>
            <Field label="Cluster">
              <NativeSelect name="clusterId" defaultValue={vm?.clusterId ?? ""}>
                <option value="">Unassigned</option>
                {clusters.map((cluster) => (
                  <option key={cluster.id} value={cluster.id}>{cluster.name}</option>
                ))}
              </NativeSelect>
            </Field>
            <Field label="vCenter">
              <NativeSelect name="managerId" defaultValue={vm?.managerId ?? ""}>
                <option value="">Not linked</option>
                {managers.map((manager) => (
                  <option key={manager.id} value={manager.id}>{manager.name}</option>
                ))}
              </NativeSelect>
            </Field>
            <Field label="Power state">
              <NativeSelect name="powerState" defaultValue={vm?.powerState ?? "unknown"}>
                {POWER_STATES.map((value) => <option key={value} value={value}>{humanize(value)}</option>)}
              </NativeSelect>
            </Field>
          </div>
        </section>

        <section>
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">Configuration</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Guest OS">
              <Input name="guestOs" defaultValue={vm?.guestOs ?? ""} placeholder="Ubuntu Linux (64-bit)" />
            </Field>
            <Field label="Guest OS version">
              <Input name="guestOsVersion" defaultValue={vm?.guestOsVersion ?? ""} placeholder="24.04" />
            </Field>
            <Field label="vCPU">
              <Input name="vcpu" type="number" min={0} defaultValue={vm?.vcpu ?? ""} />
            </Field>
            <Field label="Memory (GB)">
              <Input name="memoryGb" type="number" min={0} step="0.5" defaultValue={mbToGb(vm?.memoryMb) ?? ""} />
            </Field>
            <Field label="Provisioned disk (GB)">
              <Input name="provisionedDiskGb" type="number" min={0} defaultValue={bytesToGb(vm?.provisionedDiskBytes)} />
            </Field>
            <Field label="Used disk (GB)">
              <Input name="usedDiskGb" type="number" min={0} defaultValue={bytesToGb(vm?.usedDiskBytes)} />
            </Field>
            <Field label="BIOS UUID">
              <Input name="biosUuid" defaultValue={vm?.biosUuid ?? ""} placeholder="421e4a1c-…" />
            </Field>
            <Field label="Instance UUID">
              <Input name="instanceUuid" defaultValue={vm?.instanceUuid ?? ""} placeholder="5001a2b3-…" />
            </Field>
            <Field label="MoRef ID">
              <Input name="moRefId" defaultValue={vm?.moRefId ?? ""} placeholder="vm-101" />
            </Field>
            <Field label="VMware Tools">
              <Input name="toolsStatus" defaultValue={vm?.toolsStatus ?? ""} placeholder="ok" />
            </Field>
          </div>
        </section>

        <section>
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">Datastores</h3>
          {datastores.length === 0 ? (
            <p className="text-xs text-slate-500">No datastores recorded yet.</p>
          ) : (
            <div className="grid gap-1.5 sm:grid-cols-2">
              {datastores.map((store) => (
                <label key={store.id} className="flex items-center gap-2 rounded border border-slate-200 px-2 py-1.5 text-xs text-slate-700">
                  <input
                    type="checkbox"
                    name="datastoreIds"
                    value={store.id}
                    defaultChecked={selectedDatastores.has(store.id)}
                    className="h-3.5 w-3.5 rounded border-slate-300"
                  />
                  <span className="truncate">{store.name}</span>
                  <span className="ml-auto shrink-0 text-[10px] text-slate-400">{formatBytes(store.capacityBytes)}</span>
                </label>
              ))}
            </div>
          )}
        </section>
      </form>
    </Modal>
  );
}

/* -------------------------------------------------------------------------- */
/* Datastore                                                                  */
/* -------------------------------------------------------------------------- */

function DatastoreModal({
  open,
  datastore,
  clusters,
  managers,
  onClose,
  onSaved,
}: {
  open: boolean;
  datastore: DatastoreRow | null;
  clusters: ClusterRow[];
  managers: ManagerRow[];
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const { submitting, error, submit } = useEntityForm(onSaved);

  return (
    <Modal
      open={open}
      onOpenChange={(value) => !value && onClose()}
      title={datastore ? `Edit ${datastore.name}` : "New datastore"}
      description="Capacity is entered in GB; free space and utilisation are calculated by the API."
      footer={<FormFooter onClose={onClose} formId="vmware-datastore-form" editing={Boolean(datastore)} submitting={submitting} label="Create datastore" />}
    >
      <form
        id="vmware-datastore-form"
        onSubmit={(event) =>
          submit(event, {
            path: datastore ? `/vmware/datastores/${datastore.id}` : "/vmware/datastores",
            editing: Boolean(datastore),
            transform: (payload) => {
              const capacity = gbToBytes(payload.capacityGb);
              const used = gbToBytes(payload.usedGb);
              delete payload.capacityGb;
              delete payload.usedGb;
              if (capacity !== undefined) payload.capacityBytes = capacity;
              if (used !== undefined) payload.usedBytes = used;
            },
          })
        }
        className="space-y-3"
      >
        <ErrorBanner message={error} />
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Name" required>
            <Input name="name" required defaultValue={datastore?.name ?? ""} placeholder="DS-PROD-01" />
          </Field>
          <Field label="Type">
            <NativeSelect name="type" defaultValue={datastore?.type ?? "VMFS"}>
              {DATASTORE_TYPES.map((value) => <option key={value} value={value}>{value}</option>)}
            </NativeSelect>
          </Field>
          <Field label="Cluster">
            <NativeSelect name="clusterId" defaultValue={datastore?.clusterId ?? ""}>
              <option value="">Unassigned</option>
              {clusters.map((cluster) => (
                <option key={cluster.id} value={cluster.id}>{cluster.name}</option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="vCenter">
            <NativeSelect name="managerId" defaultValue={datastore?.managerId ?? ""}>
              <option value="">Not linked</option>
              {managers.map((manager) => (
                <option key={manager.id} value={manager.id}>{manager.name}</option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Access type">
            <Input name="accessType" defaultValue={datastore?.accessType ?? ""} placeholder="Fibre Channel" />
          </Field>
          <Field label="MoRef ID">
            <Input name="moRefId" defaultValue={datastore?.moRefId ?? ""} placeholder="datastore-101" />
          </Field>
          <Field label="Capacity (GB)">
            <Input name="capacityGb" type="number" min={0} defaultValue={bytesToGb(datastore?.capacityBytes)} />
          </Field>
          <Field label="Used (GB)">
            <Input name="usedGb" type="number" min={0} defaultValue={bytesToGb(datastore?.usedBytes)} />
          </Field>
        </div>
      </form>
    </Modal>
  );
}

/* -------------------------------------------------------------------------- */

function InfoField({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded border border-slate-200 px-2 py-1.5">
      <p className="text-[10px] uppercase tracking-wide text-slate-400">{label}</p>
      <p className="truncate text-xs font-medium text-slate-800">{value}</p>
    </div>
  );
}
