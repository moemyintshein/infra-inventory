import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Boxes,
  Box,
  Database,
  Globe,
  HardDrive,
  Layers,
  LayoutGrid,
  List,
  MoreHorizontal,
  Pencil,
  Plus,
  Server,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { api, type ListResponse } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { cn, formatBytes, humanize } from "@/lib/utils";
import { formToPayload } from "@/lib/forms";
import { DataTable, TableFooter, type Column } from "@/components/shared/table";
import { FilterBar, PageHeader, SearchInput, StatusBadge } from "@/components/shared/common";
import { ExportMenu } from "@/components/shared/export-menu";
import { Button, Card, Field, Input } from "@/components/ui/primitives";
import { ConfirmDialog, Modal } from "@/components/ui/dialog";
import { FilterSelect, NativeSelect } from "@/components/ui/select";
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

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface ClusterRow {
  id: string;
  name: string;
  endpoint: string;
  version: string | null;
  connectionStatus: string;
  nodeCount: number;
  namespaceCount: number;
  workloadCount: number;
  podCount: number;
  serviceCount: number;
  ingressCount: number;
  pvCount: number;
  lastSyncAt: string | null;
  integration: { id: string; name: string; type: string; isEnabled: boolean } | null;
  asset: { id: string; hostname: string; displayName: string | null } | null;
  _count?: {
    namespaces: number;
    nodes: number;
    workloads: number;
    pods: number;
    services: number;
    ingresses: number;
    persistentVolumes: number;
    persistentVolumeClaims: number;
  };
}

interface NamespaceRow {
  id: string;
  name: string;
  status: string;
  clusterId: string;
  workloadCount: number;
  podCount: number;
  cluster: { id: string; name: string };
}

interface NodeRow {
  id: string;
  name: string;
  status: string;
  roles: string[] | null;
  version: string | null;
  osImage: string | null;
  containerRuntime: string | null;
  internalIp: string | null;
  externalIp: string | null;
  cpuCapacityCores: number | null;
  memoryCapacityMb: number | null;
  podCapacity: number | null;
  podCount: number;
  cluster: { id: string; name: string; endpoint: string };
  asset: { id: string; hostname: string; displayName: string | null; status: string; primaryIp: string | null } | null;
  _count?: { pods: number };
}

interface WorkloadRow {
  id: string;
  kind: string;
  namespace: string;
  name: string;
  status: string;
  replicasDesired: number | null;
  replicasReady: number | null;
  replicasAvailable: number | null;
  images: string[] | null;
  cluster: { id: string; name: string };
  asset: { id: string; hostname: string; displayName: string | null; status: string } | null;
  _count?: { pods: number };
}

interface PodRow {
  id: string;
  namespace: string;
  name: string;
  phase: string;
  qosClass: string | null;
  podIp: string | null;
  hostIp: string | null;
  restartCount: number;
  containerCount: number;
  cpuRequestMillicores: number | null;
  memoryRequestMb: number | null;
  images: string[] | null;
  cluster: { id: string; name: string };
  node: { id: string; name: string; assetId: string | null } | null;
  workload: { id: string; kind: string; namespace: string; name: string; assetId: string | null } | null;
}

interface ServiceRow {
  id: string;
  namespace: string;
  name: string;
  type: string;
  clusterIp: string | null;
  externalIps: string[] | null;
  ports: Array<{ name?: string | null; port?: number | null; protocol?: string | null; targetPort?: string | number | null }> | null;
  cluster: { id: string; name: string };
}

interface IngressRow {
  id: string;
  namespace: string;
  name: string;
  className: string | null;
  hosts: string[] | null;
  tls: Array<{ hosts?: string[]; secretName?: string | null }> | null;
  cluster: { id: string; name: string };
}

interface PersistentVolumeRow {
  id: string;
  name: string;
  capacityBytes: string;
  accessModes: string[] | null;
  reclaimPolicy: string | null;
  status: string;
  storageClass: string | null;
  claimNamespace: string | null;
  claimName: string | null;
  cluster: { id: string; name: string };
}

interface PersistentVolumeClaimRow {
  id: string;
  namespace: string;
  name: string;
  status: string;
  volumeName: string | null;
  capacityBytes: string;
  accessModes: string[] | null;
  storageClass: string | null;
  cluster: { id: string; name: string };
}

interface IntegrationRow {
  id: string;
  name: string;
  type: string;
  isEnabled: boolean;
}

type ModalKind = "cluster" | "node" | "workload" | null;

const TABS = [
  { value: "clusters", label: "Clusters", icon: Layers },
  { value: "namespaces", label: "Namespaces", icon: Boxes },
  { value: "nodes", label: "Nodes", icon: Server },
  { value: "workloads", label: "Workloads", icon: Box },
  { value: "pods", label: "Pods", icon: Box },
  { value: "services", label: "Services", icon: Globe },
  { value: "ingresses", label: "Ingress", icon: Globe },
  { value: "storage", label: "Storage", icon: Database },
] as const;

const EXPORT_PATHS: Record<string, string> = {
  clusters: "/export/kubernetes/clusters",
  namespaces: "/export/kubernetes/namespaces",
  nodes: "/export/kubernetes/nodes",
  workloads: "/export/kubernetes/workloads",
  pods: "/export/kubernetes/pods",
  services: "/export/kubernetes/services",
  ingresses: "/export/kubernetes/ingresses",
  storage: "/export/kubernetes/persistent-volumes",
};

const NAMESPACED_TABS = new Set(["workloads", "pods", "services", "ingresses", "storage"]);

export function KubernetesPage() {
  const { hasPermission } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const canWrite = hasPermission("kubernetes:write");
  const canDelete = hasPermission("kubernetes:delete");

  const [tab, setTab] = useState<string>(searchParams.get("tab") ?? "clusters");
  const [view, setView] = useState<"cards" | "list">("cards");
  const [q, setQ] = useState(searchParams.get("q") ?? "");
  const [clusterFilter, setClusterFilter] = useState("all");
  const [namespaceFilter, setNamespaceFilter] = useState("all");
  const [kindFilter, setKindFilter] = useState("all");
  const [phaseFilter, setPhaseFilter] = useState("all");
  const [storageKind, setStorageKind] = useState<"pv" | "pvc">("pv");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  const [modal, setModal] = useState<ModalKind>(null);
  const [editingCluster, setEditingCluster] = useState<ClusterRow | null>(null);
  const [editingNode, setEditingNode] = useState<NodeRow | null>(null);
  const [editingWorkload, setEditingWorkload] = useState<WorkloadRow | null>(null);
  const [deleteCluster, setDeleteCluster] = useState<ClusterRow | null>(null);
  const [deleteNode, setDeleteNode] = useState<NodeRow | null>(null);
  const [deleteWorkload, setDeleteWorkload] = useState<WorkloadRow | null>(null);
  const [deleteAssetToo, setDeleteAssetToo] = useState(false);

  const effectiveClusterId = clusterFilter === "all" ? undefined : clusterFilter;
  const effectiveNamespace = namespaceFilter === "all" ? undefined : namespaceFilter;

  const filters = useMemo(
    () => ({
      page,
      pageSize,
      q: q || undefined,
      clusterId: effectiveClusterId,
      namespace: effectiveNamespace,
      kind: kindFilter === "all" ? undefined : kindFilter,
      phase: phaseFilter === "all" ? undefined : phaseFilter,
    }),
    [page, pageSize, q, effectiveClusterId, effectiveNamespace, kindFilter, phaseFilter],
  );

  const clusters = useQuery({
    queryKey: ["kubernetes", "clusters"],
    queryFn: () => api.get<{ data: ClusterRow[] }>("/kubernetes/clusters"),
  });
  const clusterRows = clusters.data?.data ?? [];

  const integrations = useQuery({
    queryKey: ["integrations", "kubernetes"],
    queryFn: () => api.get<{ data: IntegrationRow[] }>("/integrations"),
    enabled: canWrite,
  });
  const kubernetesIntegrations = (integrations.data?.data ?? []).filter((integration) => integration.type === "kubernetes");

  const namespaceNames = useQuery({
    queryKey: ["kubernetes", "namespace-names", effectiveClusterId],
    queryFn: () =>
      api.get<{ data: string[] }>("/kubernetes/namespace-names", { clusterId: effectiveClusterId }),
    enabled: NAMESPACED_TABS.has(tab),
  });

  const namespaces = useQuery({
    queryKey: ["kubernetes", "namespaces", effectiveClusterId],
    queryFn: () => api.get<{ data: NamespaceRow[] }>("/kubernetes/namespaces", { clusterId: effectiveClusterId }),
    enabled: tab === "namespaces",
  });

  const nodes = useQuery({
    queryKey: ["kubernetes", "nodes", filters],
    queryFn: () => api.get<ListResponse<NodeRow>>("/kubernetes/nodes", filters),
    enabled: tab === "nodes",
  });

  const workloads = useQuery({
    queryKey: ["kubernetes", "workloads", filters],
    queryFn: () => api.get<ListResponse<WorkloadRow>>("/kubernetes/workloads", filters),
    enabled: tab === "workloads",
  });

  const pods = useQuery({
    queryKey: ["kubernetes", "pods", filters],
    queryFn: () => api.get<ListResponse<PodRow>>("/kubernetes/pods", filters),
    enabled: tab === "pods",
  });

  const services = useQuery({
    queryKey: ["kubernetes", "services", filters],
    queryFn: () => api.get<ListResponse<ServiceRow>>("/kubernetes/services", filters),
    enabled: tab === "services",
  });

  const ingresses = useQuery({
    queryKey: ["kubernetes", "ingresses", filters],
    queryFn: () => api.get<ListResponse<IngressRow>>("/kubernetes/ingresses", filters),
    enabled: tab === "ingresses",
  });

  const persistentVolumes = useQuery({
    queryKey: ["kubernetes", "persistent-volumes", filters],
    queryFn: () => api.get<ListResponse<PersistentVolumeRow>>("/kubernetes/persistent-volumes", filters),
    enabled: tab === "storage" && storageKind === "pv",
  });

  const persistentVolumeClaims = useQuery({
    queryKey: ["kubernetes", "persistent-volume-claims", filters],
    queryFn: () => api.get<ListResponse<PersistentVolumeClaimRow>>("/kubernetes/persistent-volume-claims", filters),
    enabled: tab === "storage" && storageKind === "pvc",
  });

  useEffect(() => {
    const requestedTab = searchParams.get("tab");
    if (requestedTab && TABS.some((entry) => entry.value === requestedTab)) setTab(requestedTab);
    const requestedQuery = searchParams.get("q");
    if (requestedQuery !== null) setQ(requestedQuery);
  }, [searchParams]);

  const changeTab = (value: string) => {
    setTab(value);
    setPage(1);
    setQ("");
    setNamespaceFilter("all");
    setKindFilter("all");
    setPhaseFilter("all");
    const next = new URLSearchParams(searchParams);
    next.set("tab", value);
    next.delete("q");
    setSearchParams(next, { replace: true });
  };

  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["kubernetes"] }),
      queryClient.invalidateQueries({ queryKey: ["assets"] }),
      queryClient.invalidateQueries({ queryKey: ["dashboard"] }),
      queryClient.invalidateQueries({ queryKey: ["search"] }),
    ]);
  };

  const closeModals = () => {
    setModal(null);
    setEditingCluster(null);
    setEditingNode(null);
    setEditingWorkload(null);
  };

  const saveCluster = useMutation({
    mutationFn: (payload: Record<string, unknown>) =>
      editingCluster
        ? api.patch(`/kubernetes/clusters/${editingCluster.id}`, payload)
        : api.post("/kubernetes/clusters", payload),
    onSuccess: async () => {
      toast.success(editingCluster ? "Cluster updated" : "Cluster created");
      closeModals();
      await refresh();
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const saveNode = useMutation({
    mutationFn: (payload: Record<string, unknown>) =>
      editingNode ? api.patch(`/kubernetes/nodes/${editingNode.id}`, payload) : api.post("/kubernetes/nodes", payload),
    onSuccess: async () => {
      toast.success(editingNode ? "Node updated" : "Node created");
      closeModals();
      await refresh();
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const saveWorkload = useMutation({
    mutationFn: (payload: Record<string, unknown>) =>
      editingWorkload
        ? api.patch(`/kubernetes/workloads/${editingWorkload.id}`, payload)
        : api.post("/kubernetes/workloads", payload),
    onSuccess: async () => {
      toast.success(editingWorkload ? "Workload updated" : "Workload created");
      closeModals();
      await refresh();
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const removeRecord = useMutation({
    mutationFn: ({ path }: { path: string }) =>
      api.delete(`${path}${deleteAssetToo ? "?deleteAsset=true" : ""}`),
    onSuccess: async () => {
      toast.success("Kubernetes record removed");
      setDeleteCluster(null);
      setDeleteNode(null);
      setDeleteWorkload(null);
      setDeleteAssetToo(false);
      await refresh();
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const actionMenu = (onEdit: (() => void) | null, onDelete: (() => void) | null, assetId?: string | null) => (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label="Actions">
          <MoreHorizontal className="h-4 w-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        {assetId ? <DropdownMenuItem onSelect={() => navigate(`/assets/${assetId}`)}>Open asset</DropdownMenuItem> : null}
        {onEdit && canWrite ? (
          <DropdownMenuItem onSelect={onEdit}>
            <Pencil className="h-3.5 w-3.5" /> Edit
          </DropdownMenuItem>
        ) : null}
        {onDelete && canDelete ? (
          <DropdownMenuItem destructive onSelect={onDelete}>
            <Trash2 className="h-3.5 w-3.5" /> Remove
          </DropdownMenuItem>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );

  const newButton = () => {
    if (!canWrite) return null;
    if (tab === "clusters") {
      return (
        <Button variant="primary" size="sm" onClick={() => { setEditingCluster(null); setModal("cluster"); }}>
          <Plus className="h-3.5 w-3.5" /> New cluster
        </Button>
      );
    }
    if (tab === "nodes") {
      return (
        <Button variant="primary" size="sm" onClick={() => { setEditingNode(null); setModal("node"); }}>
          <Plus className="h-3.5 w-3.5" /> New node
        </Button>
      );
    }
    if (tab === "workloads") {
      return (
        <Button variant="primary" size="sm" onClick={() => { setEditingWorkload(null); setModal("workload"); }}>
          <Plus className="h-3.5 w-3.5" /> New workload
        </Button>
      );
    }
    return null;
  };

  // -------------------------------------------------------------------------
  // Columns
  // -------------------------------------------------------------------------

  const clusterColumns: Array<Column<ClusterRow>> = [
    {
      key: "name",
      header: "Cluster",
      render: (cluster) => (
        <div className="min-w-0">
          <p className="truncate font-medium text-slate-900">{cluster.name}</p>
          <p className="truncate text-[11px] text-slate-400">{cluster.endpoint}</p>
        </div>
      ),
    },
    { key: "version", header: "Version", render: (cluster) => <span className="text-xs text-slate-600">{cluster.version ?? "—"}</span> },
    { key: "connectionStatus", header: "Connection", render: (cluster) => <StatusBadge status={cluster.connectionStatus} /> },
    { key: "nodes", header: "Nodes", align: "right", render: (cluster) => <span className="text-xs text-slate-600">{cluster._count?.nodes ?? cluster.nodeCount}</span> },
    { key: "namespaces", header: "Namespaces", align: "right", render: (cluster) => <span className="text-xs text-slate-600">{cluster._count?.namespaces ?? cluster.namespaceCount}</span> },
    { key: "workloads", header: "Workloads", align: "right", render: (cluster) => <span className="text-xs text-slate-600">{cluster._count?.workloads ?? cluster.workloadCount}</span> },
    { key: "pods", header: "Pods", align: "right", render: (cluster) => <span className="text-xs text-slate-600">{cluster._count?.pods ?? cluster.podCount}</span> },
    { key: "services", header: "Services", align: "right", render: (cluster) => <span className="text-xs text-slate-600">{cluster._count?.services ?? cluster.serviceCount}</span> },
    {
      key: "actions",
      header: "",
      align: "right",
      render: (cluster) =>
        actionMenu(
          () => { setEditingCluster(cluster); setModal("cluster"); },
          () => { setDeleteCluster(cluster); setDeleteAssetToo(false); },
          cluster.asset?.id,
        ),
    },
  ];

  const namespaceColumns: Array<Column<NamespaceRow>> = [
    { key: "name", header: "Namespace", render: (row) => <span className="font-medium text-slate-900">{row.name}</span> },
    { key: "cluster", header: "Cluster", render: (row) => <span className="text-xs text-slate-600">{row.cluster.name}</span> },
    { key: "status", header: "Status", render: (row) => <StatusBadge status={row.status.toLowerCase()} label={row.status} /> },
    { key: "workloads", header: "Workloads", align: "right", render: (row) => <span className="text-xs text-slate-600">{row.workloadCount}</span> },
    { key: "pods", header: "Pods", align: "right", render: (row) => <span className="text-xs text-slate-600">{row.podCount}</span> },
  ];

  const nodeColumns: Array<Column<NodeRow>> = [
    {
      key: "name",
      header: "Node",
      render: (row) => (
        <div className="min-w-0">
          {row.asset ? (
            <Link to={`/assets/${row.asset.id}`} className="block truncate font-medium text-slate-900 hover:text-brand-600 hover:underline">
              {row.name}
            </Link>
          ) : (
            <p className="truncate font-medium text-slate-900">{row.name}</p>
          )}
          <p className="truncate text-[11px] text-slate-400">{row.internalIp ?? row.cluster.name}</p>
        </div>
      ),
    },
    { key: "status", header: "Status", render: (row) => <StatusBadge status={row.status.toLowerCase()} label={row.status} /> },
    { key: "roles", header: "Roles", render: (row) => <span className="text-[11px] text-slate-600">{(row.roles ?? []).join(", ") || "—"}</span> },
    { key: "version", header: "Kubelet", render: (row) => <span className="text-xs text-slate-600">{row.version ?? "—"}</span> },
    { key: "cpu", header: "CPU", align: "right", render: (row) => <span className="text-xs text-slate-600">{row.cpuCapacityCores ?? "—"}</span> },
    { key: "memory", header: "Memory", align: "right", render: (row) => <span className="text-xs text-slate-600">{row.memoryCapacityMb ? formatBytes(row.memoryCapacityMb * 1024 * 1024) : "—"}</span> },
    { key: "pods", header: "Pods", align: "right", render: (row) => <span className="text-xs text-slate-600">{row._count?.pods ?? row.podCount}</span> },
    {
      key: "actions",
      header: "",
      align: "right",
      render: (row) =>
        actionMenu(
          () => { setEditingNode(row); setModal("node"); },
          () => { setDeleteNode(row); setDeleteAssetToo(false); },
          row.asset?.id,
        ),
    },
  ];

  const workloadColumns: Array<Column<WorkloadRow>> = [
    {
      key: "name",
      header: "Workload",
      render: (row) => (
        <div className="min-w-0">
          <p className="truncate font-medium text-slate-900">{row.name}</p>
          <p className="text-[11px] text-slate-400">{row.kind} · {row.namespace}</p>
        </div>
      ),
    },
    { key: "cluster", header: "Cluster", render: (row) => <span className="text-xs text-slate-600">{row.cluster.name}</span> },
    { key: "status", header: "Status", render: (row) => <StatusBadge status={row.status.toLowerCase()} label={row.status} /> },
    { key: "replicas", header: "Replicas", align: "right", render: (row) => <span className="text-xs text-slate-600">{row.replicasReady ?? 0}/{row.replicasDesired ?? 0}</span> },
    { key: "pods", header: "Pods", align: "right", render: (row) => <span className="text-xs text-slate-600">{row._count?.pods ?? 0}</span> },
    { key: "images", header: "Images", render: (row) => <span className="line-clamp-1 max-w-[240px] text-[11px] text-slate-500">{(row.images ?? []).join(", ") || "—"}</span> },
    {
      key: "actions",
      header: "",
      align: "right",
      render: (row) =>
        actionMenu(
          () => { setEditingWorkload(row); setModal("workload"); },
          () => { setDeleteWorkload(row); setDeleteAssetToo(false); },
          row.asset?.id,
        ),
    },
  ];

  const podColumns: Array<Column<PodRow>> = [
    {
      key: "name",
      header: "Pod",
      render: (row) => (
        <div className="min-w-0">
          <p className="truncate font-medium text-slate-900">{row.name}</p>
          <p className="text-[11px] text-slate-400">{row.namespace} · {row.cluster.name}</p>
        </div>
      ),
    },
    { key: "phase", header: "Phase", render: (row) => <StatusBadge status={row.phase.toLowerCase()} label={row.phase} /> },
    { key: "node", header: "Node", render: (row) => <span className="text-xs text-slate-600">{row.node?.name ?? "—"}</span> },
    { key: "workload", header: "Workload", render: (row) => <span className="text-xs text-slate-600">{row.workload ? `${row.workload.kind}/${row.workload.name}` : "—"}</span> },
    { key: "podIp", header: "Pod IP", render: (row) => <span className="font-mono text-[11px] text-slate-600">{row.podIp ?? "—"}</span> },
    { key: "restarts", header: "Restarts", align: "right", render: (row) => <span className={cn("text-xs", row.restartCount > 5 ? "font-medium text-amber-600" : "text-slate-600")}>{row.restartCount}</span> },
    { key: "cpu", header: "CPU req (m)", align: "right", render: (row) => <span className="text-xs text-slate-600">{row.cpuRequestMillicores ?? "—"}</span> },
    { key: "memory", header: "Mem req", align: "right", render: (row) => <span className="text-xs text-slate-600">{row.memoryRequestMb ? `${row.memoryRequestMb} MB` : "—"}</span> },
  ];

  const serviceColumns: Array<Column<ServiceRow>> = [
    {
      key: "name",
      header: "Service",
      render: (row) => (
        <div className="min-w-0">
          <p className="truncate font-medium text-slate-900">{row.name}</p>
          <p className="text-[11px] text-slate-400">{row.namespace} · {row.cluster.name}</p>
        </div>
      ),
    },
    { key: "type", header: "Type", render: (row) => <span className="text-xs text-slate-600">{row.type}</span> },
    { key: "clusterIp", header: "Cluster IP", render: (row) => <span className="font-mono text-[11px] text-slate-600">{row.clusterIp ?? "—"}</span> },
    { key: "externalIps", header: "External IPs", render: (row) => <span className="text-[11px] text-slate-600">{(row.externalIps ?? []).join(", ") || "—"}</span> },
    {
      key: "ports",
      header: "Ports",
      render: (row) => (
        <span className="text-[11px] text-slate-600">
          {(row.ports ?? []).map((port) => `${port.port ?? ""}${port.protocol ? `/${port.protocol}` : ""}`).filter(Boolean).join(", ") || "—"}
        </span>
      ),
    },
  ];

  const ingressColumns: Array<Column<IngressRow>> = [
    {
      key: "name",
      header: "Ingress",
      render: (row) => (
        <div className="min-w-0">
          <p className="truncate font-medium text-slate-900">{row.name}</p>
          <p className="text-[11px] text-slate-400">{row.namespace} · {row.cluster.name}</p>
        </div>
      ),
    },
    { key: "className", header: "Class", render: (row) => <span className="text-xs text-slate-600">{row.className ?? "—"}</span> },
    { key: "hosts", header: "Hosts", render: (row) => <span className="text-[11px] text-slate-600">{(row.hosts ?? []).join(", ") || "—"}</span> },
    {
      key: "tls",
      header: "TLS",
      render: (row) => (
        <span className="text-[11px] text-slate-600">
          {(row.tls ?? []).map((entry) => entry.secretName ?? (entry.hosts ?? []).join(",")).filter(Boolean).join(", ") || "—"}
        </span>
      ),
    },
  ];

  const pvColumns: Array<Column<PersistentVolumeRow>> = [
    { key: "name", header: "Persistent volume", render: (row) => <span className="font-medium text-slate-900">{row.name}</span> },
    { key: "cluster", header: "Cluster", render: (row) => <span className="text-xs text-slate-600">{row.cluster.name}</span> },
    { key: "status", header: "Status", render: (row) => <StatusBadge status={row.status.toLowerCase()} label={row.status} /> },
    { key: "capacity", header: "Capacity", align: "right", render: (row) => <span className="text-xs text-slate-600">{formatBytes(row.capacityBytes)}</span> },
    { key: "storageClass", header: "Storage class", render: (row) => <span className="text-xs text-slate-600">{row.storageClass ?? "—"}</span> },
    { key: "claim", header: "Claim", render: (row) => <span className="text-[11px] text-slate-600">{row.claimNamespace ? `${row.claimNamespace}/${row.claimName}` : (row.claimName ?? "—")}</span> },
    { key: "reclaim", header: "Reclaim", render: (row) => <span className="text-xs text-slate-600">{row.reclaimPolicy ?? "—"}</span> },
  ];

  const pvcColumns: Array<Column<PersistentVolumeClaimRow>> = [
    { key: "name", header: "Claim", render: (row) => <span className="font-medium text-slate-900">{row.name}</span> },
    { key: "namespace", header: "Namespace", render: (row) => <span className="text-xs text-slate-600">{row.namespace}</span> },
    { key: "cluster", header: "Cluster", render: (row) => <span className="text-xs text-slate-600">{row.cluster.name}</span> },
    { key: "status", header: "Status", render: (row) => <StatusBadge status={row.status.toLowerCase()} label={row.status} /> },
    { key: "capacity", header: "Capacity", align: "right", render: (row) => <span className="text-xs text-slate-600">{formatBytes(row.capacityBytes)}</span> },
    { key: "volumeName", header: "Volume", render: (row) => <span className="font-mono text-[11px] text-slate-600">{row.volumeName ?? "—"}</span> },
    { key: "storageClass", header: "Storage class", render: (row) => <span className="text-xs text-slate-600">{row.storageClass ?? "—"}</span> },
  ];

  // -------------------------------------------------------------------------
  // Render helpers
  // -------------------------------------------------------------------------

  const clusterOptions = clusterRows.map((cluster) => ({ value: cluster.id, label: cluster.name }));
  const namespaceOptions = (namespaceNames.data?.data ?? []).map((name) => ({ value: name, label: name }));
  const integrationOptions = kubernetesIntegrations.map((integration) => ({ value: integration.id, label: integration.name }));

  const renderPagedTable = <T,>(
    query: { data?: ListResponse<T>; isLoading: boolean; isError: boolean; error: Error | null; refetch: () => unknown },
    columns: Array<Column<T>>,
    getRowId: (row: T) => string,
    emptyTitle: string,
    emptyDescription: string,
  ) => (
    <DataTable
      columns={columns}
      rows={query.data?.data ?? []}
      getRowId={getRowId}
      loading={query.isLoading}
      error={query.isError ? query.error : null}
      onRetry={() => void query.refetch()}
      emptyTitle={emptyTitle}
      emptyDescription={emptyDescription}
      footer={
        query.data?.meta ? (
          <TableFooter
            page={query.data.meta.page}
            pageSize={query.data.meta.pageSize}
            total={query.data.meta.total}
            totalPages={query.data.meta.totalPages}
            onPageChange={setPage}
            onPageSizeChange={(size) => { setPageSize(size); setPage(1); }}
          />
        ) : null
      }
    />
  );

  return (
    <div>
      <PageHeader
        title="Kubernetes"
        description="Read-only inventory of clusters, nodes, workloads, pods, services, ingress and persistent storage discovered from the Kubernetes API."
        breadcrumbs={[{ label: "Inventory" }, { label: "Kubernetes" }]}
        actions={
          <>
            {EXPORT_PATHS[tab] ? (
              <ExportMenu
                path={tab === "storage" && storageKind === "pvc" ? "/export/kubernetes/persistent-volume-claims" : EXPORT_PATHS[tab]}
                query={{ ...filters, page: undefined, pageSize: undefined }}
              />
            ) : null}
            {newButton()}
          </>
        }
        meta={
          <>
            <span className="rounded-md bg-slate-100 px-2 py-1 text-[11px] font-medium text-slate-600">
              {clusterRows.length} cluster(s)
            </span>
            <span className="rounded-md bg-slate-100 px-2 py-1 text-[11px] font-medium text-slate-600">
              {clusterRows.reduce((total, cluster) => total + (cluster._count?.nodes ?? cluster.nodeCount), 0)} node(s)
            </span>
            <span className="rounded-md bg-slate-100 px-2 py-1 text-[11px] font-medium text-slate-600">
              {clusterRows.reduce((total, cluster) => total + (cluster._count?.pods ?? cluster.podCount), 0)} pod(s)
            </span>
          </>
        }
      />

      <Tabs value={tab} onValueChange={changeTab}>
        <TabsList>
          {TABS.map((entry) => {
            const Icon = entry.icon;
            return (
              <TabsTrigger key={entry.value} value={entry.value}>
                <Icon className="h-3.5 w-3.5" /> {entry.label}
              </TabsTrigger>
            );
          })}
        </TabsList>

        <FilterBar className="mb-3 mt-3">
          <SearchInput value={q} onChange={(value) => { setQ(value); setPage(1); }} placeholder="Search…" className="w-full sm:w-72" />
          <FilterSelect
            value={clusterFilter}
            onValueChange={(value) => { setClusterFilter(value); setNamespaceFilter("all"); setPage(1); }}
            placeholder="All clusters"
            options={clusterOptions}
          />
          {NAMESPACED_TABS.has(tab) ? (
            <FilterSelect
              value={namespaceFilter}
              onValueChange={(value) => { setNamespaceFilter(value); setPage(1); }}
              placeholder="All namespaces"
              options={namespaceOptions}
            />
          ) : null}
          {tab === "workloads" ? (
            <FilterSelect
              value={kindFilter}
              onValueChange={(value) => { setKindFilter(value); setPage(1); }}
              placeholder="All kinds"
              options={["Deployment", "StatefulSet", "DaemonSet"].map((value) => ({ value, label: value }))}
            />
          ) : null}
          {tab === "pods" ? (
            <FilterSelect
              value={phaseFilter}
              onValueChange={(value) => { setPhaseFilter(value); setPage(1); }}
              placeholder="All phases"
              options={["Running", "Pending", "Succeeded", "Failed", "Unknown"].map((value) => ({ value, label: value }))}
            />
          ) : null}
          {tab === "clusters" ? (
            <div className="ml-auto flex items-center gap-1 rounded-lg border border-slate-200 bg-white p-0.5">
              <button
                type="button"
                className={cn("rounded-md px-2 py-1 text-xs", view === "cards" ? "bg-slate-100 text-slate-900" : "text-slate-500")}
                onClick={() => setView("cards")}
                aria-label="Card view"
              >
                <LayoutGrid className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                className={cn("rounded-md px-2 py-1 text-xs", view === "list" ? "bg-slate-100 text-slate-900" : "text-slate-500")}
                onClick={() => setView("list")}
                aria-label="List view"
              >
                <List className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : null}
          {tab === "storage" ? (
            <div className="ml-auto flex items-center gap-1 rounded-lg border border-slate-200 bg-white p-0.5">
              <button
                type="button"
                className={cn("rounded-md px-2 py-1 text-xs", storageKind === "pv" ? "bg-slate-100 text-slate-900" : "text-slate-500")}
                onClick={() => { setStorageKind("pv"); setPage(1); }}
              >
                Volumes
              </button>
              <button
                type="button"
                className={cn("rounded-md px-2 py-1 text-xs", storageKind === "pvc" ? "bg-slate-100 text-slate-900" : "text-slate-500")}
                onClick={() => { setStorageKind("pvc"); setPage(1); }}
              >
                Claims
              </button>
            </div>
          ) : null}
        </FilterBar>

        <TabsContent value="clusters">
          {view === "cards" ? (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {clusterRows.map((cluster) => (
                <Card key={cluster.id} className="p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
                      <Layers className="h-4 w-4" />
                    </div>
                    <StatusBadge status={cluster.connectionStatus} />
                  </div>
                  <p className="mt-3 truncate font-semibold text-slate-900">{cluster.name}</p>
                  <p className="truncate text-[11px] text-slate-400">{cluster.endpoint}</p>
                  <div className="mt-3 grid grid-cols-4 gap-2 text-center">
                    {[
                      { label: "Nodes", value: cluster._count?.nodes ?? cluster.nodeCount },
                      { label: "Workloads", value: cluster._count?.workloads ?? cluster.workloadCount },
                      { label: "Pods", value: cluster._count?.pods ?? cluster.podCount },
                      { label: "Services", value: cluster._count?.services ?? cluster.serviceCount },
                    ].map((stat) => (
                      <div key={stat.label} className="rounded-md bg-slate-50 px-1.5 py-1.5">
                        <p className="text-sm font-semibold text-slate-900">{stat.value}</p>
                        <p className="text-[10px] text-slate-400">{stat.label}</p>
                      </div>
                    ))}
                  </div>
                  <div className="mt-3 flex items-center justify-between text-[11px] text-slate-400">
                    <span>v{cluster.version ?? "—"}</span>
                    <div className="flex items-center gap-1">
                      {canWrite ? (
                        <Button variant="ghost" size="icon-sm" onClick={() => { setEditingCluster(cluster); setModal("cluster"); }} aria-label="Edit cluster">
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                      ) : null}
                      {canDelete ? (
                        <Button variant="ghost" size="icon-sm" onClick={() => { setDeleteCluster(cluster); setDeleteAssetToo(false); }} aria-label="Delete cluster">
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      ) : null}
                    </div>
                  </div>
                </Card>
              ))}
              {clusterRows.length === 0 && !clusters.isLoading ? (
                <Card className="col-span-full p-8 text-center">
                  <Layers className="mx-auto h-6 w-6 text-slate-300" />
                  <p className="mt-2 text-sm font-medium text-slate-700">No Kubernetes clusters yet</p>
                  <p className="mt-1 text-xs text-slate-500">Add a cluster manually or run a Kubernetes discovery job to import one.</p>
                </Card>
              ) : null}
            </div>
          ) : (
            <DataTable
              columns={clusterColumns}
              rows={clusterRows}
              getRowId={(row) => row.id}
              loading={clusters.isLoading}
              error={clusters.isError ? (clusters.error as Error) : null}
              onRetry={() => void clusters.refetch()}
              emptyTitle="No Kubernetes clusters yet"
              emptyDescription="Add a cluster or run a Kubernetes discovery job."
            />
          )}
        </TabsContent>

        <TabsContent value="namespaces">
          <DataTable
            columns={namespaceColumns}
            rows={namespaces.data?.data ?? []}
            getRowId={(row) => row.id}
            loading={namespaces.isLoading}
            error={namespaces.isError ? (namespaces.error as Error) : null}
            onRetry={() => void namespaces.refetch()}
            emptyTitle="No namespaces"
            emptyDescription="Namespaces are imported by Kubernetes discovery."
          />
        </TabsContent>

        <TabsContent value="nodes">
          {renderPagedTable(nodes, nodeColumns, (row) => row.id, "No Kubernetes nodes", "Nodes are created by discovery or can be added manually.")}
        </TabsContent>

        <TabsContent value="workloads">
          {renderPagedTable(workloads, workloadColumns, (row) => row.id, "No Kubernetes workloads", "Deployments, StatefulSets and DaemonSets appear after discovery.")}
        </TabsContent>

        <TabsContent value="pods">
          {renderPagedTable(pods, podColumns, (row) => row.id, "No pods", "Pods are imported by Kubernetes discovery.")}
        </TabsContent>

        <TabsContent value="services">
          {renderPagedTable(services, serviceColumns, (row) => row.id, "No services", "Services are imported by Kubernetes discovery.")}
        </TabsContent>

        <TabsContent value="ingresses">
          {renderPagedTable(ingresses, ingressColumns, (row) => row.id, "No ingress resources", "Ingress resources are imported by Kubernetes discovery.")}
        </TabsContent>

        <TabsContent value="storage">
          {storageKind === "pv"
            ? renderPagedTable(persistentVolumes, pvColumns, (row) => row.id, "No persistent volumes", "Persistent volumes are imported by Kubernetes discovery.")
            : renderPagedTable(persistentVolumeClaims, pvcColumns, (row) => row.id, "No persistent volume claims", "Persistent volume claims are imported by Kubernetes discovery.")}
        </TabsContent>
      </Tabs>

      {/* Cluster form ------------------------------------------------------ */}
      <Modal
        open={modal === "cluster"}
        onOpenChange={(open) => (open ? null : closeModals())}
        title={editingCluster ? "Edit Kubernetes cluster" : "New Kubernetes cluster"}
        description="A cluster is an asset-backed record. Discovery links to it via the selected integration."
        footer={
          <>
            <Button variant="outline" size="sm" onClick={closeModals}>Cancel</Button>
            <Button variant="primary" size="sm" form="cluster-form" type="submit" loading={saveCluster.isPending}>
              {editingCluster ? "Save changes" : "Create cluster"}
            </Button>
          </>
        }
      >
        <form
          id="cluster-form"
          className="grid gap-3 sm:grid-cols-2"
          onSubmit={(event) => {
            event.preventDefault();
            saveCluster.mutate(formToPayload(event.currentTarget));
          }}
        >
          <Field label="Cluster name" required className="sm:col-span-2">
            <Input name="name" defaultValue={editingCluster?.name ?? ""} required maxLength={200} placeholder="prod-cluster" />
          </Field>
          <Field label="API endpoint" required className="sm:col-span-2">
            <Input name="endpoint" defaultValue={editingCluster?.endpoint ?? ""} required placeholder="https://api.cluster.example.com:6443" />
          </Field>
          <Field label="Version">
            <Input name="version" defaultValue={editingCluster?.version ?? ""} placeholder="v1.31.2" />
          </Field>
          <Field label="Connection state">
            <NativeSelect name="connectionStatus" defaultValue={editingCluster?.connectionStatus ?? "unknown"}>
              {["connected", "disconnected", "not_responding", "unknown"].map((state) => (
                <option key={state} value={state}>{humanize(state)}</option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Integration" hint="Link the cluster to a Kubernetes integration so discovery updates it." className="sm:col-span-2">
            <NativeSelect name="integrationId" defaultValue={editingCluster?.integration?.id ?? ""}>
              <option value="">No integration</option>
              {integrationOptions.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </NativeSelect>
          </Field>
        </form>
      </Modal>

      {/* Node form --------------------------------------------------------- */}
      <Modal
        open={modal === "node"}
        onOpenChange={(open) => (open ? null : closeModals())}
        title={editingNode ? "Edit Kubernetes node" : "New Kubernetes node"}
        description="Node records are asset-backed. Leave the asset link unset to create one automatically."
        footer={
          <>
            <Button variant="outline" size="sm" onClick={closeModals}>Cancel</Button>
            <Button variant="primary" size="sm" form="node-form" type="submit" loading={saveNode.isPending}>
              {editingNode ? "Save changes" : "Create node"}
            </Button>
          </>
        }
      >
        <form
          id="node-form"
          className="grid gap-3 sm:grid-cols-2"
          onSubmit={(event) => {
            event.preventDefault();
            saveNode.mutate(formToPayload(event.currentTarget));
          }}
        >
          <Field label="Cluster" required>
            <NativeSelect name="clusterId" defaultValue={editingNode?.cluster.id ?? clusterOptions[0]?.value ?? ""} required>
              <option value="" disabled>Select a cluster</option>
              {clusterOptions.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Node name" required>
            <Input name="name" defaultValue={editingNode?.name ?? ""} required maxLength={253} placeholder="worker-01" />
          </Field>
          <Field label="Status">
            <NativeSelect name="status" defaultValue={editingNode?.status ?? "Unknown"}>
              {["Ready", "NotReady", "SchedulingDisabled", "Unknown"].map((state) => (
                <option key={state} value={state}>{state}</option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Internal IP">
            <Input name="internalIp" defaultValue={editingNode?.internalIp ?? ""} placeholder="10.0.0.10" />
          </Field>
          <Field label="Kubelet version">
            <Input name="version" defaultValue={editingNode?.version ?? ""} placeholder="v1.31.2" />
          </Field>
          <Field label="Container runtime">
            <Input name="containerRuntime" defaultValue={editingNode?.containerRuntime ?? ""} placeholder="containerd://2.0.0" />
          </Field>
          <Field label="OS image" className="sm:col-span-2">
            <Input name="osImage" defaultValue={editingNode?.osImage ?? ""} placeholder="Ubuntu 24.04.1 LTS" />
          </Field>
          <Field label="CPU cores">
            <Input name="cpuCapacityCores" type="number" min={0} defaultValue={editingNode?.cpuCapacityCores ?? ""} />
          </Field>
          <Field label="Memory (MB)">
            <Input name="memoryCapacityMb" type="number" min={0} defaultValue={editingNode?.memoryCapacityMb ?? ""} />
          </Field>
          <Field label="Pod capacity">
            <Input name="podCapacity" type="number" min={0} defaultValue={editingNode?.podCapacity ?? ""} />
          </Field>
        </form>
      </Modal>

      {/* Workload form ----------------------------------------------------- */}
      <Modal
        open={modal === "workload"}
        onOpenChange={(open) => (open ? null : closeModals())}
        title={editingWorkload ? "Edit Kubernetes workload" : "New Kubernetes workload"}
        description="Deployments, StatefulSets and DaemonSets are asset-backed; pods remain module records."
        footer={
          <>
            <Button variant="outline" size="sm" onClick={closeModals}>Cancel</Button>
            <Button variant="primary" size="sm" form="workload-form" type="submit" loading={saveWorkload.isPending}>
              {editingWorkload ? "Save changes" : "Create workload"}
            </Button>
          </>
        }
      >
        <form
          id="workload-form"
          className="grid gap-3 sm:grid-cols-2"
          onSubmit={(event) => {
            event.preventDefault();
            saveWorkload.mutate(formToPayload(event.currentTarget));
          }}
        >
          <Field label="Cluster" required>
            <NativeSelect name="clusterId" defaultValue={editingWorkload?.cluster.id ?? clusterOptions[0]?.value ?? ""} required>
              <option value="" disabled>Select a cluster</option>
              {clusterOptions.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Kind" required>
            <NativeSelect name="kind" defaultValue={editingWorkload?.kind ?? "Deployment"}>
              {["Deployment", "StatefulSet", "DaemonSet"].map((kind) => (
                <option key={kind} value={kind}>{kind}</option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Namespace" required>
            <Input name="namespace" defaultValue={editingWorkload?.namespace ?? "default"} required maxLength={253} />
          </Field>
          <Field label="Name" required>
            <Input name="name" defaultValue={editingWorkload?.name ?? ""} required maxLength={253} placeholder="api" />
          </Field>
          <Field label="Status">
            <Input name="status" defaultValue={editingWorkload?.status ?? "unknown"} maxLength={50} />
          </Field>
          <Field label="Desired replicas">
            <Input name="replicasDesired" type="number" min={0} defaultValue={editingWorkload?.replicasDesired ?? ""} />
          </Field>
          <Field label="Ready replicas">
            <Input name="replicasReady" type="number" min={0} defaultValue={editingWorkload?.replicasReady ?? ""} />
          </Field>
          <Field label="Available replicas">
            <Input name="replicasAvailable" type="number" min={0} defaultValue={editingWorkload?.replicasAvailable ?? ""} />
          </Field>
        </form>
      </Modal>

      {/* Delete confirmations ---------------------------------------------- */}
      <ConfirmDialog
        open={Boolean(deleteCluster)}
        onOpenChange={(open) => (open ? null : setDeleteCluster(null))}
        title="Remove Kubernetes cluster?"
        description={`${deleteCluster?.name ?? "This cluster"} will be removed from inventory. Discovered child records are retained until the next sync.`}
        confirmLabel="Remove cluster"
        destructive
        loading={removeRecord.isPending}
        onConfirm={() => deleteCluster && removeRecord.mutate({ path: `/kubernetes/clusters/${deleteCluster.id}` })}
      >
        <label className="flex items-center gap-2 text-xs text-slate-600">
          <input type="checkbox" checked={deleteAssetToo} onChange={(event) => setDeleteAssetToo(event.target.checked)} />
          Also retire the linked CMDB asset
        </label>
      </ConfirmDialog>

      <ConfirmDialog
        open={Boolean(deleteNode)}
        onOpenChange={(open) => (open ? null : setDeleteNode(null))}
        title="Remove Kubernetes node?"
        description={`${deleteNode?.name ?? "This node"} will be removed from Kubernetes inventory.`}
        confirmLabel="Remove node"
        destructive
        loading={removeRecord.isPending}
        onConfirm={() => deleteNode && removeRecord.mutate({ path: `/kubernetes/nodes/${deleteNode.id}` })}
      >
        <label className="flex items-center gap-2 text-xs text-slate-600">
          <input type="checkbox" checked={deleteAssetToo} onChange={(event) => setDeleteAssetToo(event.target.checked)} />
          Also retire the linked CMDB asset
        </label>
      </ConfirmDialog>

      <ConfirmDialog
        open={Boolean(deleteWorkload)}
        onOpenChange={(open) => (open ? null : setDeleteWorkload(null))}
        title="Remove Kubernetes workload?"
        description={`${deleteWorkload?.name ?? "This workload"} will be removed from Kubernetes inventory.`}
        confirmLabel="Remove workload"
        destructive
        loading={removeRecord.isPending}
        onConfirm={() => deleteWorkload && removeRecord.mutate({ path: `/kubernetes/workloads/${deleteWorkload.id}` })}
      >
        <label className="flex items-center gap-2 text-xs text-slate-600">
          <input type="checkbox" checked={deleteAssetToo} onChange={(event) => setDeleteAssetToo(event.target.checked)} />
          Also retire the linked CMDB asset
        </label>
      </ConfirmDialog>

      <p className="mt-4 flex items-center gap-1.5 text-[11px] text-slate-400">
        <HardDrive className="h-3 w-3" /> Kubernetes inventory is read-only against the cluster API; the UI never starts, stops, scales or deletes cluster resources.
      </p>
    </div>
  );
}
