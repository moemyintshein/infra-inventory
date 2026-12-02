import type { Integration } from "@prisma/client";
import { UnprocessableError } from "../../../lib/errors";
import { fetchWithTlsOptions } from "../../../lib/tls-fetch";
import type {
  DiscoveredHost,
  DiscoveredKubernetesIngress,
  DiscoveredKubernetesNamespace,
  DiscoveredKubernetesNode,
  DiscoveredKubernetesPersistentVolume,
  DiscoveredKubernetesPersistentVolumeClaim,
  DiscoveredKubernetesPod,
  DiscoveredKubernetesService,
  DiscoveredKubernetesWorkload,
  DiscoveryContext,
  DiscoveryProvider,
} from "../types";

interface KubernetesConfig {
  clusterName?: string;
  namespaceAllowlist?: string[];
  namespaceExclude?: string[];
  includeSystemNamespaces?: boolean;
  labelSelector?: string;
  maxObjects?: number;
  /** PEM bundle for clusters that use a private CA. */
  caPem?: string;
  /** Opt out of TLS certificate verification; intended for lab clusters only. */
  skipTlsVerify?: boolean;
}

interface KMetadata {
  name?: string;
  namespace?: string;
  uid?: string;
  labels?: Record<string, string>;
  ownerReferences?: Array<{ kind?: string; name?: string }>;
  creationTimestamp?: string;
  continue?: string;
}

interface KList<T> {
  items?: T[];
  metadata?: KMetadata;
}

interface KNode {
  metadata?: KMetadata;
  spec?: { podCIDR?: string; unschedulable?: boolean };
  status?: {
    conditions?: Array<{ type?: string; status?: string }>;
    nodeInfo?: { kubeletVersion?: string; osImage?: string; containerRuntimeVersion?: string };
    addresses?: Array<{ type?: string; address?: string }>;
    capacity?: Record<string, string>;
    allocatable?: Record<string, string>;
  };
}

interface KNamespace {
  metadata?: KMetadata;
  status?: { phase?: string };
}

interface KContainer {
  name?: string;
  image?: string;
  resources?: {
    requests?: Record<string, string>;
    limits?: Record<string, string>;
  };
}

interface KPod {
  metadata?: KMetadata;
  spec?: { nodeName?: string; containers?: KContainer[]; initContainers?: KContainer[] };
  status?: {
    phase?: string;
    qosClass?: string;
    podIP?: string;
    hostIP?: string;
    startTime?: string;
    containerStatuses?: Array<{ restartCount?: number }>;
  };
}

interface KService {
  metadata?: KMetadata;
  spec?: {
    type?: string;
    clusterIP?: string;
    externalIPs?: string[];
    selector?: Record<string, string>;
    ports?: Array<{ name?: string; port?: number; targetPort?: string | number; protocol?: string; nodePort?: number }>;
  };
}

interface KIngress {
  metadata?: KMetadata;
  spec?: {
    ingressClassName?: string;
    rules?: Array<{ host?: string; http?: { paths?: Array<{ path?: string; pathType?: string }> } }>;
    tls?: Array<{ hosts?: string[]; secretName?: string }>;
  };
}

interface KPersistentVolume {
  metadata?: KMetadata;
  spec?: {
    capacity?: Record<string, string>;
    accessModes?: string[];
    persistentVolumeReclaimPolicy?: string;
    storageClassName?: string;
    claimRef?: { namespace?: string; name?: string };
  };
  status?: { phase?: string };
}

interface KPersistentVolumeClaim {
  metadata?: KMetadata;
  spec?: { volumeName?: string; storageClassName?: string; accessModes?: string[]; resources?: { requests?: Record<string, string> } };
  status?: { phase?: string; capacity?: Record<string, string> };
}

interface KWorkload {
  metadata?: KMetadata;
  spec?: {
    replicas?: number;
    template?: { spec?: { containers?: KContainer[]; initContainers?: KContainer[] } };
  };
  status?: {
    replicas?: number;
    readyReplicas?: number;
    availableReplicas?: number;
    numberReady?: number;
    desiredNumberScheduled?: number;
  };
}

const SYSTEM_NAMESPACES = new Set(["kube-system", "kube-public", "kube-node-lease"]);
const DEFAULT_MAX_OBJECTS = 5000;
const PAGE_SIZE = 500;

function configOf(integration: Integration): KubernetesConfig {
  return (integration.config ?? {}) as KubernetesConfig;
}

function normalizedList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((entry): entry is string => typeof entry === "string" && entry.trim().length > 0).map((entry) => entry.trim());
}

function parseCpuMillicores(value: string | undefined): number | null {
  if (!value) return null;
  const match = /^([0-9.]+)(m?)$/.exec(value.trim());
  if (!match) return null;
  const amount = Number(match[1]);
  if (!Number.isFinite(amount)) return null;
  return Math.max(0, Math.round(match[2] === "m" ? amount : amount * 1000));
}

function parseMemoryMb(value: string | undefined): number | null {
  if (!value) return null;
  const match = /^([0-9.]+)(Ki|Mi|Gi|Ti|K|M|G|T)?$/.exec(value.trim());
  if (!match) return null;
  const amount = Number(match[1]);
  if (!Number.isFinite(amount)) return null;
  const multiplier: Record<string, number> = {
    Ki: 1 / 1024,
    Mi: 1,
    Gi: 1024,
    Ti: 1024 * 1024,
    K: 1000 / (1024 * 1024),
    M: 1_000_000 / (1024 * 1024),
    G: 1_000_000_000 / (1024 * 1024),
    T: 1_000_000_000_000 / (1024 * 1024),
  };
  const factor = match[2] ? (multiplier[match[2]] ?? 1) : 1 / (1024 * 1024);
  return Math.max(0, Math.round(amount * factor));
}

function parseBytes(value: string | undefined): number | null {
  if (!value) return null;
  const match = /^([0-9.]+)(Ki|Mi|Gi|Ti|K|M|G|T)?$/.exec(value.trim());
  if (!match) return null;
  const amount = Number(match[1]);
  if (!Number.isFinite(amount)) return null;
  const multipliers: Record<string, number> = {
    Ki: 1024,
    Mi: 1024 ** 2,
    Gi: 1024 ** 3,
    Ti: 1024 ** 4,
    K: 1000,
    M: 1000 ** 2,
    G: 1000 ** 3,
    T: 1000 ** 4,
  };
  return Math.max(0, Math.round(amount * (match[2] ? (multipliers[match[2]] ?? 1) : 1)));
}

function sumCpu(containers: KContainer[]): number | null {
  let total = 0;
  let seen = false;
  for (const container of containers) {
    const value = parseCpuMillicores(container.resources?.requests?.cpu);
    if (value !== null) {
      total += value;
      seen = true;
    }
  }
  return seen ? total : null;
}

function sumMemory(containers: KContainer[], field: "requests" | "limits"): number | null {
  let total = 0;
  let seen = false;
  for (const container of containers) {
    const value = parseMemoryMb(container.resources?.[field]?.memory);
    if (value !== null) {
      total += value;
      seen = true;
    }
  }
  return seen ? total : null;
}

function sumCpuLimits(containers: KContainer[]): number | null {
  let total = 0;
  let seen = false;
  for (const container of containers) {
    const value = parseCpuMillicores(container.resources?.limits?.cpu);
    if (value !== null) {
      total += value;
      seen = true;
    }
  }
  return seen ? total : null;
}

function imagesOf(containers: KContainer[] | undefined): string[] {
  return [...new Set((containers ?? []).map((container) => container.image).filter((image): image is string => Boolean(image)))];
}

function nodeStatus(node: KNode): string {
  const ready = node.status?.conditions?.find((condition) => condition.type === "Ready");
  if (node.spec?.unschedulable) return "SchedulingDisabled";
  return ready?.status === "True" ? "Ready" : "NotReady";
}

function nodeAddress(node: KNode, type: "InternalIP" | "ExternalIP"): string | null {
  return node.status?.addresses?.find((address) => address.type === type)?.address ?? null;
}

function nodeRoles(node: KNode): string[] {
  const labels = node.metadata?.labels ?? {};
  const roles = Object.keys(labels)
    .filter((key) => key.startsWith("node-role.kubernetes.io/"))
    .map((key) => key.slice("node-role.kubernetes.io/".length))
    .filter(Boolean);
  return roles.length > 0 ? roles : ["worker"];
}

function workloadImages(workload: KWorkload): string[] {
  return imagesOf([...(workload.spec?.template?.spec?.containers ?? []), ...(workload.spec?.template?.spec?.initContainers ?? [])]);
}

function workloadStatus(kind: string, workload: KWorkload): string {
  if (kind === "DaemonSet") {
    const desired = workload.status?.desiredNumberScheduled ?? 0;
    const ready = workload.status?.numberReady ?? 0;
    return desired === 0 ? "Available" : ready >= desired ? "Available" : "Progressing";
  }
  const desired = workload.spec?.replicas ?? workload.status?.replicas ?? 0;
  const ready = workload.status?.readyReplicas ?? 0;
  if (desired === 0) return "ScaledToZero";
  return ready >= desired ? "Available" : ready === 0 ? "Unavailable" : "Progressing";
}

/** Resolves a pod's owning workload using owner references, with a name-prefix fallback for ReplicaSets. */
function ownerWorkloadKey(pod: KPod, workloadKeys: Set<string>): string | null {
  const namespace = pod.metadata?.namespace ?? "";
  const owner = pod.metadata?.ownerReferences?.[0];
  if (owner?.kind && owner.name) {
    if (owner.kind === "StatefulSet" || owner.kind === "DaemonSet") {
      const key = `${owner.kind}/${namespace}/${owner.name}`;
      if (workloadKeys.has(key)) return key;
    }
    if (owner.kind === "ReplicaSet") {
      // ReplicaSet names are `<deployment>-<hash>`; the deployment owns the set.
      const deployment = owner.name.replace(/-[a-z0-9]+$/i, "");
      const key = `Deployment/${namespace}/${deployment}`;
      if (workloadKeys.has(key)) return key;
    }
  }

  const podName = pod.metadata?.name ?? "";
  let best: string | null = null;
  for (const key of workloadKeys) {
    const [, keyNamespace, keyName] = key.split("/");
    if (keyNamespace !== namespace || !keyName) continue;
    if (podName.startsWith(`${keyName}-`) && (!best || keyName.length > (best.split("/")[2]?.length ?? 0))) {
      best = key;
    }
  }
  return best;
}

export function kubernetesProvider(): DiscoveryProvider {
  const type = "kubernetes" as const;

  async function request<T>(context: DiscoveryContext, base: string, path: string, config: KubernetesConfig): Promise<T> {
    const token = context.credential?.secret;
    if (!token) throw new UnprocessableError("Kubernetes discovery requires a service-account token credential");

    const signal = AbortSignal.any([context.signal, AbortSignal.timeout(30_000)]);
    const response = await fetchWithTlsOptions(
      `${base}${path}`,
      {
        method: "GET",
        headers: { accept: "application/json", authorization: `Bearer ${token}` },
        signal,
        redirect: "manual",
      },
      { skipTlsVerify: config.skipTlsVerify === true, caPem: config.caPem ?? null },
    );

    if (response.status === 401 || response.status === 403) {
      throw new Error(`Kubernetes API rejected the service-account token (HTTP ${response.status})`);
    }
    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      throw new Error(`Kubernetes API request failed (HTTP ${response.status})${detail ? `: ${detail.slice(0, 200)}` : ""}`);
    }
    return (await response.json()) as T;
  }

  async function list<T>(
    context: DiscoveryContext,
    base: string,
    path: string,
    config: KubernetesConfig,
    maxObjects: number,
  ): Promise<T[]> {
    const rows: T[] = [];
    let continueToken: string | undefined;
    const selector = config.labelSelector?.trim();

    do {
      const params = new URLSearchParams({ limit: String(PAGE_SIZE) });
      if (selector) params.set("labelSelector", selector);
      if (continueToken) params.set("continue", continueToken);
      const separator = path.includes("?") ? "&" : "?";
      const page = await request<KList<T>>(context, base, `${path}${separator}${params.toString()}`, config);
      rows.push(...(page.items ?? []));
      continueToken = page.metadata?.continue || undefined;
      if (rows.length >= maxObjects) return rows.slice(0, maxObjects);
    } while (continueToken);

    return rows;
  }

  return {
    type,

    validate(integration: Integration): void {
      if (!integration.endpoint) throw new UnprocessableError("This Kubernetes integration has no API endpoint configured");
      let url: URL;
      try {
        url = new URL(integration.endpoint);
      } catch {
        throw new UnprocessableError("Enter a valid Kubernetes API endpoint URL");
      }
      if (url.protocol !== "https:" && url.protocol !== "http:") {
        throw new UnprocessableError("The Kubernetes API endpoint must use http or https");
      }
      const config = configOf(integration);
      if (config.caPem && !config.caPem.includes("BEGIN CERTIFICATE")) {
        throw new UnprocessableError("The CA certificate must be a PEM bundle containing BEGIN CERTIFICATE");
      }
    },

    async discover(context: DiscoveryContext): Promise<DiscoveredHost[]> {
      const integration = context.integration;
      const config = configOf(integration);
      const base = (integration.endpoint ?? "").replace(/\/+$/, "");
      const maxObjects = Math.max(1, Math.min(config.maxObjects ?? DEFAULT_MAX_OBJECTS, 20_000));
      const clusterName = config.clusterName?.trim() || integration.name;
      const managementIp = /^\d{1,3}(\.\d{1,3}){3}$|:/.test(new URL(base).hostname) ? new URL(base).hostname : null;

      const versionInfo = await request<{ gitVersion?: string }>(context, base, "/version", config).catch(() => ({ gitVersion: null }));
      const cluster = {
        externalId: base,
        name: clusterName,
        endpoint: base,
        version: versionInfo.gitVersion ?? null,
        managementIp,
      };

      if (await context.isCancelled()) return [];

      const [nodeRows, namespaceRows] = await Promise.all([
        list<KNode>(context, base, "/api/v1/nodes", config, maxObjects),
        list<KNamespace>(context, base, "/api/v1/namespaces", config, maxObjects),
      ]);

      const allowlist = new Set(normalizedList(config.namespaceAllowlist));
      const excludes = new Set(normalizedList(config.namespaceExclude));
      const includeSystem = config.includeSystemNamespaces !== false;

      const namespaceAllowed = (namespace: string): boolean => {
        if (excludes.has(namespace)) return false;
        if (!includeSystem && SYSTEM_NAMESPACES.has(namespace)) return false;
        if (allowlist.size > 0) return allowlist.has(namespace);
        return true;
      };

      const namespaces = namespaceRows
        .map((namespace): DiscoveredKubernetesNamespace => ({
          name: namespace.metadata?.name ?? "",
          status: namespace.status?.phase ?? "Active",
          labels: namespace.metadata?.labels ?? {},
        }))
        .filter((namespace) => Boolean(namespace.name) && namespaceAllowed(namespace.name));

      const deployments = await list<KWorkload>(context, base, "/apis/apps/v1/deployments", config, maxObjects);
      const statefulSets = await list<KWorkload>(context, base, "/apis/apps/v1/statefulsets", config, maxObjects);
      const daemonSets = await list<KWorkload>(context, base, "/apis/apps/v1/daemonsets", config, maxObjects);

      const workloads: DiscoveredKubernetesWorkload[] = [];
      const workloadKeys = new Set<string>();
      const addWorkloads = (kind: "Deployment" | "StatefulSet" | "DaemonSet", rows: KWorkload[]) => {
        for (const workload of rows) {
          const namespace = workload.metadata?.namespace ?? "";
          const name = workload.metadata?.name ?? "";
          if (!namespace || !name || !namespaceAllowed(namespace)) continue;
          const externalId = `${kind}/${namespace}/${name}`;
          workloadKeys.add(externalId);
          const replicas = workload.spec?.replicas ?? workload.status?.replicas ?? 0;
          workloads.push({
            externalId,
            kind,
            namespace,
            name,
            status: workloadStatus(kind, workload),
            replicasDesired: replicas,
            replicasReady: workload.status?.readyReplicas ?? 0,
            replicasAvailable:
              kind === "DaemonSet"
                ? (workload.status?.numberReady ?? 0)
                : (workload.status?.availableReplicas ?? workload.status?.readyReplicas ?? 0),
            images: workloadImages(workload),
          });
        }
      };
      addWorkloads("Deployment", deployments);
      addWorkloads("StatefulSet", statefulSets);
      addWorkloads("DaemonSet", daemonSets);

      if (await context.isCancelled()) return [];

      const podRows = await list<KPod>(context, base, "/api/v1/pods", config, maxObjects);
      const pods: DiscoveredKubernetesPod[] = [];
      for (const pod of podRows) {
        const namespace = pod.metadata?.namespace ?? "";
        const name = pod.metadata?.name ?? "";
        if (!namespace || !name || !namespaceAllowed(namespace)) continue;
        const containers = [...(pod.spec?.containers ?? []), ...(pod.spec?.initContainers ?? [])];
        const restarts = (pod.status?.containerStatuses ?? []).reduce((total, container) => total + (container.restartCount ?? 0), 0);
        pods.push({
          externalId: `${namespace}/${name}`,
          namespace,
          name,
          nodeName: pod.spec?.nodeName ?? null,
          workloadExternalId: ownerWorkloadKey(pod, workloadKeys),
          phase: pod.status?.phase ?? "Unknown",
          qosClass: pod.status?.qosClass ?? null,
          podIp: pod.status?.podIP ?? null,
          hostIp: pod.status?.hostIP ?? null,
          restartCount: restarts,
          containerCount: containers.length,
          images: imagesOf(containers),
          cpuRequestMillicores: sumCpu(containers),
          memoryRequestMb: sumMemory(containers, "requests"),
          cpuLimitMillicores: sumCpuLimits(containers),
          memoryLimitMb: sumMemory(containers, "limits"),
          startedAt: pod.status?.startTime ? new Date(pod.status.startTime) : null,
        });
      }

      const [serviceRows, ingressRows, pvRows, pvcRows] = await Promise.all([
        list<KService>(context, base, "/api/v1/services", config, maxObjects),
        list<KIngress>(context, base, "/apis/networking.k8s.io/v1/ingresses", config, maxObjects).catch(() => []),
        list<KPersistentVolume>(context, base, "/api/v1/persistentvolumes", config, maxObjects),
        list<KPersistentVolumeClaim>(context, base, "/api/v1/persistentvolumeclaims", config, maxObjects),
      ]);

      const services: DiscoveredKubernetesService[] = serviceRows
        .filter((service) => namespaceAllowed(service.metadata?.namespace ?? ""))
        .map((service) => ({
          namespace: service.metadata?.namespace ?? "",
          name: service.metadata?.name ?? "",
          type: service.spec?.type ?? "ClusterIP",
          clusterIp: service.spec?.clusterIP ?? null,
          externalIps: service.spec?.externalIPs ?? [],
          selector: service.spec?.selector ?? {},
          ports: (service.spec?.ports ?? []).map((port) => ({
            name: port.name ?? null,
            port: port.port ?? null,
            targetPort: port.targetPort ?? null,
            protocol: port.protocol ?? null,
            nodePort: port.nodePort ?? null,
          })),
        }))
        .filter((service) => Boolean(service.name));

      const ingresses: DiscoveredKubernetesIngress[] = ingressRows
        .filter((ingress) => namespaceAllowed(ingress.metadata?.namespace ?? ""))
        .map((ingress) => ({
          namespace: ingress.metadata?.namespace ?? "",
          name: ingress.metadata?.name ?? "",
          className: ingress.spec?.ingressClassName ?? null,
          hosts: [...new Set((ingress.spec?.rules ?? []).map((rule) => rule.host).filter((host): host is string => Boolean(host)))],
          tls: (ingress.spec?.tls ?? []).map((entry) => ({ hosts: entry.hosts ?? [], secretName: entry.secretName ?? null })),
        }))
        .filter((ingress) => Boolean(ingress.name));

      const persistentVolumes: DiscoveredKubernetesPersistentVolume[] = pvRows.map((volume) => ({
        name: volume.metadata?.name ?? "",
        capacityBytes: parseBytes(volume.spec?.capacity?.storage),
        accessModes: volume.spec?.accessModes ?? [],
        reclaimPolicy: volume.spec?.persistentVolumeReclaimPolicy ?? null,
        status: volume.status?.phase ?? "Unknown",
        storageClass: volume.spec?.storageClassName ?? null,
        claimNamespace: volume.spec?.claimRef?.namespace ?? null,
        claimName: volume.spec?.claimRef?.name ?? null,
      }));

      const persistentVolumeClaims: DiscoveredKubernetesPersistentVolumeClaim[] = pvcRows
        .filter((claim) => namespaceAllowed(claim.metadata?.namespace ?? ""))
        .map((claim) => ({
          namespace: claim.metadata?.namespace ?? "",
          name: claim.metadata?.name ?? "",
          status: claim.status?.phase ?? "Unknown",
          volumeName: claim.spec?.volumeName ?? null,
          capacityBytes: parseBytes(claim.status?.capacity?.storage ?? claim.spec?.resources?.requests?.storage),
          accessModes: claim.spec?.accessModes ?? [],
          storageClass: claim.spec?.storageClassName ?? null,
        }));

      // Namespace counters are derived from the snapshot so the UI does not
      // need extra aggregation queries for the tab badges.
      const podCounts = new Map<string, number>();
      for (const pod of pods) podCounts.set(pod.namespace, (podCounts.get(pod.namespace) ?? 0) + 1);
      const workloadCounts = new Map<string, number>();
      for (const workload of workloads) workloadCounts.set(workload.namespace, (workloadCounts.get(workload.namespace) ?? 0) + 1);
      for (const namespace of namespaces) {
        namespace.podCount = podCounts.get(namespace.name) ?? 0;
        namespace.workloadCount = workloadCounts.get(namespace.name) ?? 0;
      }

      const hosts: DiscoveredHost[] = [];

      // Node/workload assets are emitted before the cluster snapshot. The
      // processor orders providers so nodes and workloads are persisted first,
      // then the cluster host writes the high-churn module tables in one go.
      for (const node of nodeRows) {
        const name = node.metadata?.name ?? "";
        if (!name) continue;
        const internalIp = nodeAddress(node, "InternalIP");
        hosts.push({
          externalId: `${cluster.externalId}/node/${name}`,
          assetTypeSlug: "kubernetes_node",
          hostname: name,
          fields: {
            displayName: name,
            managementIp: internalIp,
            primaryIp: internalIp,
            osVersion: node.status?.nodeInfo?.osImage ?? null,
            description: "Kubernetes node discovered from the cluster API",
          },
          kubernetes: {
            entity: "node",
            cluster,
            node: {
              externalId: `${cluster.externalId}/node/${name}`,
              name,
              status: nodeStatus(node),
              roles: nodeRoles(node),
              version: node.status?.nodeInfo?.kubeletVersion ?? null,
              osImage: node.status?.nodeInfo?.osImage ?? null,
              containerRuntime: node.status?.nodeInfo?.containerRuntimeVersion ?? null,
              internalIp,
              externalIp: nodeAddress(node, "ExternalIP"),
              cpuCapacityCores: parseCpuMillicores(node.status?.capacity?.cpu) !== null ? Math.round((parseCpuMillicores(node.status?.capacity?.cpu) ?? 0) / 1000) : null,
              memoryCapacityMb: parseMemoryMb(node.status?.capacity?.memory),
              podCapacity: node.status?.capacity?.pods ? Number(node.status.capacity.pods) : null,
            },
          },
        });
      }

      for (const workload of workloads) {
        hosts.push({
          externalId: `${cluster.externalId}/${workload.externalId}`,
          assetTypeSlug: "kubernetes_workload",
          hostname: `${workload.kind}-${workload.namespace}-${workload.name}`.toLowerCase(),
          fields: {
            displayName: `${workload.kind} ${workload.namespace}/${workload.name}`,
            description: `Kubernetes ${workload.kind} discovered from cluster ${clusterName}`,
          },
          kubernetes: { entity: "workload", cluster, workload },
        });
      }

      hosts.push({
        externalId: `cluster:${cluster.externalId}`,
        assetTypeSlug: "kubernetes_cluster",
        hostname: clusterName.toLowerCase().replace(/[^a-z0-9.-]+/g, "-").slice(0, 200) || "kubernetes-cluster",
        fields: {
          displayName: clusterName,
          managementIp,
          primaryIp: managementIp,
          description: `Kubernetes cluster ${clusterName} discovered from ${base}`,
        },
        kubernetes: {
          entity: "cluster",
          cluster,
          namespaces,
          nodes: nodeRows
            .map((node): DiscoveredKubernetesNode | null => {
              const name = node.metadata?.name ?? "";
              if (!name) return null;
              const internalIp = nodeAddress(node, "InternalIP");
              return {
                externalId: `${cluster.externalId}/node/${name}`,
                name,
                status: nodeStatus(node),
                roles: nodeRoles(node),
                version: node.status?.nodeInfo?.kubeletVersion ?? null,
                osImage: node.status?.nodeInfo?.osImage ?? null,
                containerRuntime: node.status?.nodeInfo?.containerRuntimeVersion ?? null,
                internalIp,
                externalIp: nodeAddress(node, "ExternalIP"),
                cpuCapacityCores:
                  parseCpuMillicores(node.status?.capacity?.cpu) !== null
                    ? Math.round((parseCpuMillicores(node.status?.capacity?.cpu) ?? 0) / 1000)
                    : null,
                memoryCapacityMb: parseMemoryMb(node.status?.capacity?.memory),
                podCapacity: node.status?.capacity?.pods ? Number(node.status.capacity.pods) : null,
              };
            })
            .filter((node): node is DiscoveredKubernetesNode => Boolean(node)),
          workloads,
          pods,
          services,
          ingresses,
          persistentVolumes,
          persistentVolumeClaims,
        },
      });

      return hosts;
    },
  };
}

export const kubernetes = kubernetesProvider();
