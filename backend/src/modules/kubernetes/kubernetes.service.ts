import type { Prisma } from "@prisma/client";
import type { Request } from "express";
import { buildMeta, type ListMeta } from "@infravault/shared";
import { prisma, type Tx } from "../../lib/prisma";
import { BadRequestError, ConflictError, NotFoundError } from "../../lib/errors";
import { recordAudit, type AuditActor } from "../../lib/audit";
import { contains } from "../../lib/query";
import { createAssetForModule, hostnameFromName } from "../../lib/asset-link";

const clusterInclude = {
  integration: { select: { id: true, name: true, type: true, isEnabled: true } },
  asset: { select: { id: true, hostname: true, displayName: true, status: true, primaryIp: true, managementIp: true } },
  _count: {
    select: {
      namespaces: true,
      nodes: true,
      workloads: true,
      pods: true,
      services: true,
      ingresses: true,
      persistentVolumes: true,
      persistentVolumeClaims: true,
    },
  },
} satisfies Prisma.KubernetesClusterInclude;

const nodeInclude = {
  cluster: { select: { id: true, name: true, endpoint: true } },
  asset: {
    select: {
      id: true,
      hostname: true,
      displayName: true,
      status: true,
      primaryIp: true,
      managementIp: true,
      environment: { select: { id: true, name: true } },
    },
  },
  _count: { select: { pods: true } },
} satisfies Prisma.KubernetesNodeInclude;

const workloadInclude = {
  cluster: { select: { id: true, name: true } },
  asset: { select: { id: true, hostname: true, displayName: true, status: true } },
  _count: { select: { pods: true } },
} satisfies Prisma.KubernetesWorkloadInclude;

export interface KubernetesPageFilters {
  page: number;
  pageSize: number;
  q?: string;
  clusterId?: string;
  namespace?: string;
  status?: string;
  kind?: string;
  phase?: string;
}

// ---------------------------------------------------------------------------
// Read
// ---------------------------------------------------------------------------

export async function listClusters() {
  return prisma.kubernetesCluster.findMany({
    where: { deletedAt: null, OR: [{ assetId: null }, { asset: { deletedAt: null } }] },
    include: clusterInclude,
    orderBy: { name: "asc" },
  });
}

export async function getCluster(id: string) {
  const cluster = await prisma.kubernetesCluster.findFirst({
    where: { id, deletedAt: null },
    include: {
      ...clusterInclude,
      namespaces: { orderBy: { name: "asc" }, take: 2000 },
    },
  });
  if (!cluster) throw new NotFoundError("Kubernetes cluster");
  return cluster;
}

export async function listNamespaces(clusterId?: string) {
  return prisma.kubernetesNamespace.findMany({
    where: { cluster: { deletedAt: null }, ...(clusterId ? { clusterId } : {}) },
    include: { cluster: { select: { id: true, name: true } } },
    orderBy: { name: "asc" },
    take: 5000,
  });
}

export async function listNodes(filters: KubernetesPageFilters): Promise<{ items: unknown[]; meta: ListMeta }> {
  const where: Prisma.KubernetesNodeWhereInput = {
    cluster: { deletedAt: null },
    ...(filters.clusterId ? { clusterId: filters.clusterId } : {}),
    ...(filters.status ? { status: filters.status } : {}),
    ...(filters.q
      ? {
          OR: [
            { name: contains(filters.q) },
            { internalIp: contains(filters.q) },
            { osImage: contains(filters.q) },
            { version: contains(filters.q) },
          ],
        }
      : {}),
  };
  const [total, items] = await prisma.$transaction([
    prisma.kubernetesNode.count({ where }),
    prisma.kubernetesNode.findMany({
      where,
      include: nodeInclude,
      orderBy: { name: "asc" },
      skip: (filters.page - 1) * filters.pageSize,
      take: filters.pageSize,
    }),
  ]);
  return { items, meta: buildMeta(total, filters.page, filters.pageSize) };
}

export async function listWorkloads(filters: KubernetesPageFilters): Promise<{ items: unknown[]; meta: ListMeta }> {
  const where: Prisma.KubernetesWorkloadWhereInput = {
    cluster: { deletedAt: null },
    ...(filters.clusterId ? { clusterId: filters.clusterId } : {}),
    ...(filters.namespace ? { namespace: filters.namespace } : {}),
    ...(filters.kind ? { kind: filters.kind } : {}),
    ...(filters.q
      ? { OR: [{ name: contains(filters.q) }, { namespace: contains(filters.q) }, { kind: contains(filters.q) }] }
      : {}),
  };
  const [total, items] = await prisma.$transaction([
    prisma.kubernetesWorkload.count({ where }),
    prisma.kubernetesWorkload.findMany({
      where,
      include: workloadInclude,
      orderBy: [{ namespace: "asc" }, { kind: "asc" }, { name: "asc" }],
      skip: (filters.page - 1) * filters.pageSize,
      take: filters.pageSize,
    }),
  ]);
  return { items, meta: buildMeta(total, filters.page, filters.pageSize) };
}

export async function listPods(filters: KubernetesPageFilters): Promise<{ items: unknown[]; meta: ListMeta }> {
  const where: Prisma.KubernetesPodWhereInput = {
    cluster: { deletedAt: null },
    ...(filters.clusterId ? { clusterId: filters.clusterId } : {}),
    ...(filters.namespace ? { namespace: filters.namespace } : {}),
    ...(filters.phase ? { phase: filters.phase } : {}),
    ...(filters.q
      ? { OR: [{ name: contains(filters.q) }, { namespace: contains(filters.q) }, { podIp: contains(filters.q) }, { hostIp: contains(filters.q) }] }
      : {}),
  };
  const [total, items] = await prisma.$transaction([
    prisma.kubernetesPod.count({ where }),
    prisma.kubernetesPod.findMany({
      where,
      include: {
        cluster: { select: { id: true, name: true } },
        node: { select: { id: true, name: true, assetId: true } },
        workload: { select: { id: true, kind: true, namespace: true, name: true, assetId: true } },
      },
      orderBy: [{ namespace: "asc" }, { name: "asc" }],
      skip: (filters.page - 1) * filters.pageSize,
      take: filters.pageSize,
    }),
  ]);
  return { items, meta: buildMeta(total, filters.page, filters.pageSize) };
}

export async function listServices(filters: KubernetesPageFilters): Promise<{ items: unknown[]; meta: ListMeta }> {
  const where: Prisma.KubernetesServiceWhereInput = {
    cluster: { deletedAt: null },
    ...(filters.clusterId ? { clusterId: filters.clusterId } : {}),
    ...(filters.namespace ? { namespace: filters.namespace } : {}),
    ...(filters.q ? { OR: [{ name: contains(filters.q) }, { namespace: contains(filters.q) }, { clusterIp: contains(filters.q) }] } : {}),
  };
  const [total, items] = await prisma.$transaction([
    prisma.kubernetesService.count({ where }),
    prisma.kubernetesService.findMany({
      where,
      include: { cluster: { select: { id: true, name: true } } },
      orderBy: [{ namespace: "asc" }, { name: "asc" }],
      skip: (filters.page - 1) * filters.pageSize,
      take: filters.pageSize,
    }),
  ]);
  return { items, meta: buildMeta(total, filters.page, filters.pageSize) };
}

export async function listIngresses(filters: KubernetesPageFilters): Promise<{ items: unknown[]; meta: ListMeta }> {
  const where: Prisma.KubernetesIngressWhereInput = {
    cluster: { deletedAt: null },
    ...(filters.clusterId ? { clusterId: filters.clusterId } : {}),
    ...(filters.namespace ? { namespace: filters.namespace } : {}),
    ...(filters.q ? { OR: [{ name: contains(filters.q) }, { namespace: contains(filters.q) }, { className: contains(filters.q) }] } : {}),
  };
  const [total, items] = await prisma.$transaction([
    prisma.kubernetesIngress.count({ where }),
    prisma.kubernetesIngress.findMany({
      where,
      include: { cluster: { select: { id: true, name: true } } },
      orderBy: [{ namespace: "asc" }, { name: "asc" }],
      skip: (filters.page - 1) * filters.pageSize,
      take: filters.pageSize,
    }),
  ]);
  return { items, meta: buildMeta(total, filters.page, filters.pageSize) };
}

export async function listPersistentVolumes(filters: KubernetesPageFilters): Promise<{ items: unknown[]; meta: ListMeta }> {
  const where: Prisma.KubernetesPersistentVolumeWhereInput = {
    cluster: { deletedAt: null },
    ...(filters.clusterId ? { clusterId: filters.clusterId } : {}),
    ...(filters.q ? { OR: [{ name: contains(filters.q) }, { storageClass: contains(filters.q) }, { claimName: contains(filters.q) }] } : {}),
  };
  const [total, items] = await prisma.$transaction([
    prisma.kubernetesPersistentVolume.count({ where }),
    prisma.kubernetesPersistentVolume.findMany({
      where,
      include: { cluster: { select: { id: true, name: true } } },
      orderBy: { name: "asc" },
      skip: (filters.page - 1) * filters.pageSize,
      take: filters.pageSize,
    }),
  ]);
  return { items, meta: buildMeta(total, filters.page, filters.pageSize) };
}

export async function listPersistentVolumeClaims(filters: KubernetesPageFilters): Promise<{ items: unknown[]; meta: ListMeta }> {
  const where: Prisma.KubernetesPersistentVolumeClaimWhereInput = {
    cluster: { deletedAt: null },
    ...(filters.clusterId ? { clusterId: filters.clusterId } : {}),
    ...(filters.namespace ? { namespace: filters.namespace } : {}),
    ...(filters.q ? { OR: [{ name: contains(filters.q) }, { namespace: contains(filters.q) }, { volumeName: contains(filters.q) }] } : {}),
  };
  const [total, items] = await prisma.$transaction([
    prisma.kubernetesPersistentVolumeClaim.count({ where }),
    prisma.kubernetesPersistentVolumeClaim.findMany({
      where,
      include: { cluster: { select: { id: true, name: true } } },
      orderBy: [{ namespace: "asc" }, { name: "asc" }],
      skip: (filters.page - 1) * filters.pageSize,
      take: filters.pageSize,
    }),
  ]);
  return { items, meta: buildMeta(total, filters.page, filters.pageSize) };
}

/** Namespace names for the filter dropdown. */
export async function listNamespaceNames(clusterId?: string) {
  const rows = await prisma.kubernetesNamespace.findMany({
    where: { cluster: { deletedAt: null }, ...(clusterId ? { clusterId } : {}) },
    select: { name: true, clusterId: true },
    orderBy: { name: "asc" },
    take: 5000,
  });
  return [...new Set(rows.map((row) => row.name))].sort((a, b) => a.localeCompare(b));
}

// ---------------------------------------------------------------------------
// Manual cluster, node and workload entry
// ---------------------------------------------------------------------------

async function assertIntegration(db: Tx | typeof prisma, id: string | null | undefined): Promise<void> {
  if (!id) return;
  const integration = await db.integration.findFirst({ where: { id, deletedAt: null }, select: { id: true, type: true } });
  if (!integration) throw new BadRequestError("The selected integration does not exist");
  if (integration.type !== "kubernetes") throw new BadRequestError("Select a Kubernetes integration");
}

export async function createCluster(input: Record<string, unknown>, actor: AuditActor, req: Request) {
  await assertIntegration(prisma, input.integrationId as string | undefined);
  if (input.integrationId) {
    const linked = await prisma.kubernetesCluster.findFirst({
      where: { integrationId: input.integrationId as string, deletedAt: null },
      select: { id: true },
    });
    if (linked) throw new ConflictError("This integration is already linked to a Kubernetes cluster");
  }

  const name = String(input.name);
  const cluster = await prisma.$transaction(async (tx) => {
    let assetId = (input.assetId as string | undefined) ?? null;
    if (assetId) {
      const asset = await tx.asset.findFirst({ where: { id: assetId, deletedAt: null }, select: { id: true } });
      if (!asset) throw new BadRequestError("The selected asset does not exist");
    } else {
      assetId = await createAssetForModule(
        {
          assetTypeSlug: "kubernetes_cluster",
          hostname: (input.hostname as string | undefined) ?? hostnameFromName(name, "k8s-cluster"),
          displayName: (input.displayName as string | undefined) ?? name,
          managementIp: (input.endpoint as string | undefined) ? new URL(String(input.endpoint)).hostname : null,
          environmentId: (input.environmentId as string | undefined) ?? null,
          locationId: (input.locationId as string | undefined) ?? null,
          assetCode: (input.assetCode as string | undefined) ?? null,
          description: `Kubernetes cluster ${name}`,
        },
        tx,
      );
    }

    return tx.kubernetesCluster.create({
      data: {
        assetId,
        name,
        endpoint: String(input.endpoint),
        version: (input.version as string | undefined) ?? null,
        integrationId: (input.integrationId as string | undefined) ?? null,
        connectionStatus: (input.connectionStatus as never) ?? "unknown",
      },
      include: clusterInclude,
    });
  });

  await recordAudit({
    action: "kubernetes.cluster_created",
    entityType: "kubernetes_cluster",
    entityId: cluster.id,
    changes: { name: cluster.name, endpoint: cluster.endpoint },
    actor,
    req,
  });
  return cluster;
}

export async function updateCluster(id: string, input: Record<string, unknown>, actor: AuditActor, req: Request) {
  const existing = await prisma.kubernetesCluster.findFirst({ where: { id, deletedAt: null } });
  if (!existing) throw new NotFoundError("Kubernetes cluster");
  await assertIntegration(prisma, input.integrationId as string | undefined);

  if (input.integrationId && input.integrationId !== existing.integrationId) {
    const linked = await prisma.kubernetesCluster.findFirst({
      where: { integrationId: input.integrationId as string, deletedAt: null, NOT: { id } },
      select: { id: true },
    });
    if (linked) throw new ConflictError("This integration is already linked to a Kubernetes cluster");
  }

  const cluster = await prisma.kubernetesCluster.update({
    where: { id },
    data: {
      ...(input.name !== undefined ? { name: input.name as string } : {}),
      ...(input.endpoint !== undefined ? { endpoint: input.endpoint as string } : {}),
      ...(input.version !== undefined ? { version: (input.version as string | null) ?? null } : {}),
      ...(input.integrationId !== undefined ? { integrationId: (input.integrationId as string | null) ?? null } : {}),
      ...(input.connectionStatus !== undefined ? { connectionStatus: input.connectionStatus as never } : {}),
    },
    include: clusterInclude,
  });

  if (input.assetId) {
    await prisma.asset.updateMany({ where: { id: input.assetId as string, deletedAt: null }, data: { displayName: cluster.name } });
    await prisma.kubernetesCluster.update({ where: { id }, data: { assetId: input.assetId as string } });
  }

  await recordAudit({
    action: "kubernetes.cluster_updated",
    entityType: "kubernetes_cluster",
    entityId: id,
    changes: input,
    actor,
    req,
  });
  return cluster;
}

async function softDeleteAsset(db: Tx | typeof prisma, assetId: string | null): Promise<void> {
  if (!assetId) return;
  await db.asset.updateMany({ where: { id: assetId, deletedAt: null }, data: { deletedAt: new Date(), status: "retired" } });
}

export async function deleteCluster(id: string, options: { deleteAsset: boolean }, actor: AuditActor, req: Request) {
  const cluster = await prisma.kubernetesCluster.findFirst({ where: { id, deletedAt: null } });
  if (!cluster) throw new NotFoundError("Kubernetes cluster");

  await prisma.$transaction(async (tx) => {
    await tx.kubernetesCluster.update({ where: { id }, data: { deletedAt: new Date(), integrationId: null } });
    if (options.deleteAsset) await softDeleteAsset(tx, cluster.assetId);
  });

  await recordAudit({
    action: "kubernetes.cluster_deleted",
    entityType: "kubernetes_cluster",
    entityId: id,
    changes: { name: cluster.name, deleteAsset: options.deleteAsset },
    actor,
    req,
  });
}

async function resolveClusterId(db: Tx | typeof prisma, id: string): Promise<{ id: string; name: string }> {
  const cluster = await db.kubernetesCluster.findFirst({ where: { id, deletedAt: null }, select: { id: true, name: true } });
  if (!cluster) throw new BadRequestError("The selected Kubernetes cluster does not exist");
  return cluster;
}

async function assetForRecord(
  db: Tx | typeof prisma,
  input: Record<string, unknown>,
  assetTypeSlug: "kubernetes_node" | "kubernetes_workload",
  fallbackName: string,
  displayName: string,
  description: string,
): Promise<string> {
  const assetId = (input.assetId as string | undefined) ?? null;
  if (assetId) {
    const asset = await db.asset.findFirst({ where: { id: assetId, deletedAt: null }, select: { id: true } });
    if (!asset) throw new BadRequestError("The selected asset does not exist");
    return assetId;
  }
  return createAssetForModule(
    {
      assetTypeSlug,
      hostname: (input.hostname as string | undefined) ?? hostnameFromName(fallbackName, assetTypeSlug),
      displayName: (input.displayName as string | undefined) ?? displayName,
      environmentId: (input.environmentId as string | undefined) ?? null,
      locationId: (input.locationId as string | undefined) ?? null,
      assetCode: (input.assetCode as string | undefined) ?? null,
      description,
    },
    db,
  );
}

export async function createNode(input: Record<string, unknown>, actor: AuditActor, req: Request) {
  const cluster = await resolveClusterId(prisma, String(input.clusterId));
  const name = String(input.name);
  const record = await prisma.$transaction(async (tx) => {
    const assetId = await assetForRecord(tx, input, "kubernetes_node", name, name, `Kubernetes node ${name} in ${cluster.name}`);
    return tx.kubernetesNode.create({
      data: {
        clusterId: cluster.id,
        assetId,
        name,
        status: (input.status as string | undefined) ?? "Unknown",
        roles: (input.roles as string[] | undefined) ?? [],
        version: (input.version as string | undefined) ?? null,
        osImage: (input.osImage as string | undefined) ?? null,
        containerRuntime: (input.containerRuntime as string | undefined) ?? null,
        internalIp: (input.internalIp as string | undefined) ?? null,
        externalIp: (input.externalIp as string | undefined) ?? null,
        cpuCapacityCores: (input.cpuCapacityCores as number | undefined) ?? null,
        memoryCapacityMb: (input.memoryCapacityMb as number | undefined) ?? null,
        podCapacity: (input.podCapacity as number | undefined) ?? null,
        podCount: (input.podCount as number | undefined) ?? 0,
      },
      include: nodeInclude,
    });
  });

  await recordAudit({
    action: "kubernetes.node_created",
    entityType: "kubernetes_node",
    entityId: record.id,
    changes: { name, cluster: cluster.name },
    actor,
    req,
  });
  return record;
}

export async function updateNode(id: string, input: Record<string, unknown>, actor: AuditActor, req: Request) {
  const existing = await prisma.kubernetesNode.findUnique({ where: { id } });
  if (!existing) throw new NotFoundError("Kubernetes node");

  const record = await prisma.kubernetesNode.update({
    where: { id },
    data: {
      ...(input.name !== undefined ? { name: input.name as string } : {}),
      ...(input.status !== undefined ? { status: input.status as string } : {}),
      ...(input.roles !== undefined ? { roles: input.roles as never } : {}),
      ...(input.version !== undefined ? { version: (input.version as string | null) ?? null } : {}),
      ...(input.osImage !== undefined ? { osImage: (input.osImage as string | null) ?? null } : {}),
      ...(input.containerRuntime !== undefined ? { containerRuntime: (input.containerRuntime as string | null) ?? null } : {}),
      ...(input.internalIp !== undefined ? { internalIp: (input.internalIp as string | null) ?? null } : {}),
      ...(input.externalIp !== undefined ? { externalIp: (input.externalIp as string | null) ?? null } : {}),
      ...(input.cpuCapacityCores !== undefined ? { cpuCapacityCores: (input.cpuCapacityCores as number | null) ?? null } : {}),
      ...(input.memoryCapacityMb !== undefined ? { memoryCapacityMb: (input.memoryCapacityMb as number | null) ?? null } : {}),
      ...(input.podCapacity !== undefined ? { podCapacity: (input.podCapacity as number | null) ?? null } : {}),
      ...(input.podCount !== undefined ? { podCount: (input.podCount as number | null) ?? 0 } : {}),
    },
    include: nodeInclude,
  });

  if (input.assetId) {
    await prisma.kubernetesNode.update({ where: { id }, data: { assetId: input.assetId as string } });
  }

  await recordAudit({
    action: "kubernetes.node_updated",
    entityType: "kubernetes_node",
    entityId: id,
    changes: input,
    actor,
    req,
  });
  return record;
}

export async function deleteNode(id: string, options: { deleteAsset: boolean }, actor: AuditActor, req: Request) {
  const node = await prisma.kubernetesNode.findUnique({ where: { id } });
  if (!node) throw new NotFoundError("Kubernetes node");
  await prisma.$transaction(async (tx) => {
    await tx.kubernetesNode.delete({ where: { id } });
    if (options.deleteAsset) await softDeleteAsset(tx, node.assetId);
  });
  await recordAudit({
    action: "kubernetes.node_deleted",
    entityType: "kubernetes_node",
    entityId: id,
    changes: { name: node.name, deleteAsset: options.deleteAsset },
    actor,
    req,
  });
}

export async function createWorkload(input: Record<string, unknown>, actor: AuditActor, req: Request) {
  const cluster = await resolveClusterId(prisma, String(input.clusterId));
  const kind = String(input.kind);
  const namespace = String(input.namespace);
  const name = String(input.name);
  const record = await prisma.$transaction(async (tx) => {
    const assetId = await assetForRecord(
      tx,
      input,
      "kubernetes_workload",
      `${kind}-${namespace}-${name}`,
      `${kind} ${namespace}/${name}`,
      `Kubernetes ${kind} ${namespace}/${name} in ${cluster.name}`,
    );
    return tx.kubernetesWorkload.create({
      data: {
        clusterId: cluster.id,
        assetId,
        kind,
        namespace,
        name,
        status: (input.status as string | undefined) ?? "unknown",
        replicasDesired: (input.replicasDesired as number | undefined) ?? null,
        replicasReady: (input.replicasReady as number | undefined) ?? null,
        replicasAvailable: (input.replicasAvailable as number | undefined) ?? null,
        images: (input.images as string[] | undefined) ?? [],
      },
      include: workloadInclude,
    });
  });

  await recordAudit({
    action: "kubernetes.workload_created",
    entityType: "kubernetes_workload",
    entityId: record.id,
    changes: { kind, namespace, name, cluster: cluster.name },
    actor,
    req,
  });
  return record;
}

export async function updateWorkload(id: string, input: Record<string, unknown>, actor: AuditActor, req: Request) {
  const existing = await prisma.kubernetesWorkload.findUnique({ where: { id } });
  if (!existing) throw new NotFoundError("Kubernetes workload");

  const record = await prisma.kubernetesWorkload.update({
    where: { id },
    data: {
      ...(input.kind !== undefined ? { kind: input.kind as string } : {}),
      ...(input.namespace !== undefined ? { namespace: input.namespace as string } : {}),
      ...(input.name !== undefined ? { name: input.name as string } : {}),
      ...(input.status !== undefined ? { status: input.status as string } : {}),
      ...(input.replicasDesired !== undefined ? { replicasDesired: (input.replicasDesired as number | null) ?? null } : {}),
      ...(input.replicasReady !== undefined ? { replicasReady: (input.replicasReady as number | null) ?? null } : {}),
      ...(input.replicasAvailable !== undefined ? { replicasAvailable: (input.replicasAvailable as number | null) ?? null } : {}),
      ...(input.images !== undefined ? { images: input.images as never } : {}),
    },
    include: workloadInclude,
  });

  if (input.assetId) {
    await prisma.kubernetesWorkload.update({ where: { id }, data: { assetId: input.assetId as string } });
  }

  await recordAudit({
    action: "kubernetes.workload_updated",
    entityType: "kubernetes_workload",
    entityId: id,
    changes: input,
    actor,
    req,
  });
  return record;
}

export async function deleteWorkload(id: string, options: { deleteAsset: boolean }, actor: AuditActor, req: Request) {
  const workload = await prisma.kubernetesWorkload.findUnique({ where: { id } });
  if (!workload) throw new NotFoundError("Kubernetes workload");
  await prisma.$transaction(async (tx) => {
    await tx.kubernetesWorkload.delete({ where: { id } });
    if (options.deleteAsset) await softDeleteAsset(tx, workload.assetId);
  });
  await recordAudit({
    action: "kubernetes.workload_deleted",
    entityType: "kubernetes_workload",
    entityId: id,
    changes: { kind: workload.kind, namespace: workload.namespace, name: workload.name, deleteAsset: options.deleteAsset },
    actor,
    req,
  });
}
