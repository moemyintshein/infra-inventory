import type { Prisma } from "@prisma/client";
import type { Request } from "express";
import { buildMeta, type ListMeta } from "@infravault/shared";
import { prisma, type Tx } from "../../lib/prisma";
import { BadRequestError, ConflictError, NotFoundError } from "../../lib/errors";
import { recordAudit, type AuditActor } from "../../lib/audit";
import { contains } from "../../lib/query";
import { capacity, createAssetForModule } from "../../lib/asset-link";

// ---------------------------------------------------------------------------
// Includes
// ---------------------------------------------------------------------------

const managerInclude = {
  integration: { select: { id: true, name: true } },
  _count: { select: { datacenters: true, hypervisors: true, virtualMachines: true, datastores: true } },
} satisfies Prisma.VirtualizationManagerInclude;

const datacenterInclude = {
  manager: { select: { id: true, name: true, endpoint: true, connectionStatus: true } },
  _count: { select: { clusters: true } },
} satisfies Prisma.DatacenterInclude;

const clusterInclude = {
  datacenter: { include: { manager: { select: { id: true, name: true } } } },
  _count: { select: { hypervisors: true, virtualMachines: true, datastores: true } },
} satisfies Prisma.ClusterInclude;

const hostInclude = {
  asset: {
    select: {
      id: true,
      hostname: true,
      displayName: true,
      status: true,
      primaryIp: true,
      managementIp: true,
      assetCode: true,
      assetCategory: true,
      environment: { select: { id: true, name: true } },
    },
  },
  cluster: { select: { id: true, name: true } },
  manager: { select: { id: true, name: true } },
  _count: { select: { virtualMachines: true } },
} satisfies Prisma.HypervisorInclude;

const vmInclude = {
  asset: {
    select: {
      id: true,
      hostname: true,
      displayName: true,
      primaryIp: true,
      status: true,
      assetCode: true,
      assetCategory: true,
      environment: { select: { id: true, name: true } },
    },
  },
  hypervisor: { include: { asset: { select: { id: true, hostname: true } } } },
  cluster: { select: { id: true, name: true } },
  datastores: { include: { datastore: { select: { id: true, name: true, capacityBytes: true, usedBytes: true } } } },
} satisfies Prisma.VirtualMachineInclude;

const datastoreInclude = {
  cluster: { select: { id: true, name: true } },
  manager: { select: { id: true, name: true } },
  asset: { select: { id: true, hostname: true } },
  _count: { select: { vms: true } },
} satisfies Prisma.DatastoreInclude;

// ---------------------------------------------------------------------------
// Read
// ---------------------------------------------------------------------------

export async function listManagers() {
  return prisma.virtualizationManager.findMany({
    where: { deletedAt: null },
    include: managerInclude,
    orderBy: { name: "asc" },
  });
}

export async function listDatacenters() {
  return prisma.datacenter.findMany({
    include: datacenterInclude,
    orderBy: { name: "asc" },
  });
}

export async function listClusters() {
  return prisma.cluster.findMany({
    include: clusterInclude,
    orderBy: { name: "asc" },
  });
}

export async function listHosts() {
  return prisma.hypervisor.findMany({
    where: { asset: { deletedAt: null } },
    include: hostInclude,
    orderBy: { createdAt: "asc" },
  });
}

export interface VirtualMachineFilters {
  page: number;
  pageSize: number;
  q?: string;
  powerState?: string;
  clusterId?: string;
  hypervisorId?: string;
}

export async function listVirtualMachines(filters: VirtualMachineFilters): Promise<{ items: unknown[]; meta: ListMeta }> {
  const where: Prisma.VirtualMachineWhereInput = {
    ...(filters.powerState ? { powerState: filters.powerState as never } : {}),
    ...(filters.clusterId ? { clusterId: filters.clusterId } : {}),
    ...(filters.hypervisorId ? { hypervisorId: filters.hypervisorId } : {}),
    ...(filters.q
      ? {
          OR: [
            { asset: { hostname: contains(filters.q) } },
            { asset: { displayName: contains(filters.q) } },
            { asset: { assetCode: contains(filters.q) } },
            { asset: { assetCategory: contains(filters.q) } },
            { guestOs: contains(filters.q) },
            { biosUuid: contains(filters.q) },
          ],
        }
      : {}),
    asset: { deletedAt: null },
  };

  const [total, items] = await prisma.$transaction([
    prisma.virtualMachine.count({ where }),
    prisma.virtualMachine.findMany({
      where,
      include: vmInclude,
      orderBy: { createdAt: "asc" },
      skip: (filters.page - 1) * filters.pageSize,
      take: filters.pageSize,
    }),
  ]);

  return { items, meta: buildMeta(total, filters.page, filters.pageSize) };
}

export async function listDatastores() {
  return prisma.datastore.findMany({
    include: datastoreInclude,
    orderBy: { name: "asc" },
  });
}

export async function getDatastore(id: string) {
  const datastore = await prisma.datastore.findUnique({
    where: { id },
    include: {
      cluster: { include: { datacenter: { include: { manager: true } } } },
      vms: { include: { virtualMachine: { include: { asset: { select: { id: true, hostname: true } } } } } },
    },
  });
  if (!datastore) throw new NotFoundError("Datastore");
  return datastore;
}

/**
 * Assets that look like VMware objects but have no detail record yet. This is
 * the migration path for assets that were created from the general asset form
 * before manual VMware entry existed.
 */
export async function listUnlinkedAssets() {
  return prisma.asset.findMany({
    where: {
      deletedAt: null,
      assetType: { category: { in: ["hypervisor", "virtual_machine"] } },
      hypervisor: null,
      virtualMachine: null,
    },
    select: {
      id: true,
      hostname: true,
      displayName: true,
      status: true,
      primaryIp: true,
      assetType: { select: { name: true, category: true } },
    },
    orderBy: { hostname: "asc" },
    take: 200,
  });
}

// ---------------------------------------------------------------------------
// Validation helpers
// ---------------------------------------------------------------------------

async function assertManagerExists(db: Tx | typeof prisma, id: string | null | undefined): Promise<void> {
  if (!id) return;
  const manager = await db.virtualizationManager.findFirst({ where: { id, deletedAt: null }, select: { id: true } });
  if (!manager) throw new BadRequestError("The selected vCenter does not exist");
}

async function assertDatacenterExists(db: Tx | typeof prisma, id: string | null | undefined): Promise<void> {
  if (!id) return;
  const datacenter = await db.datacenter.findUnique({ where: { id }, select: { id: true } });
  if (!datacenter) throw new BadRequestError("The selected datacenter does not exist");
}

async function assertClusterExists(db: Tx | typeof prisma, id: string | null | undefined): Promise<void> {
  if (!id) return;
  const cluster = await db.cluster.findUnique({ where: { id }, select: { id: true } });
  if (!cluster) throw new BadRequestError("The selected cluster does not exist");
}

async function assertHypervisorExists(db: Tx | typeof prisma, id: string | null | undefined): Promise<void> {
  if (!id) return;
  const host = await db.hypervisor.findUnique({ where: { id }, select: { id: true } });
  if (!host) throw new BadRequestError("The selected ESXi host does not exist");
}

const CATEGORY_BY_KIND = {
  hypervisor: "hypervisor",
  virtual_machine: "virtual_machine",
} as const;

/**
 * Resolves the asset for a VMware record.
 *
 * Either an existing asset is linked (its category must match the VMware role)
 * or a new asset is created from the supplied hostname so the record appears in
 * search, dashboards, relationships and reports.
 */
async function resolveAsset(
  db: Tx | typeof prisma,
  kind: keyof typeof CATEGORY_BY_KIND,
  input: {
    assetId?: string | null;
    hostname?: string | null;
    displayName?: string | null;
    managementIp?: string | null;
    environmentId?: string | null;
    locationId?: string | null;
    assetCode?: string | null;
    assetCategory?: string | null;
  },
): Promise<string> {
  if (input.assetId) {
    const asset = await db.asset.findFirst({
      where: { id: input.assetId, deletedAt: null },
      select: { id: true, assetType: { select: { category: true } } },
    });
    if (!asset) throw new BadRequestError("The selected asset does not exist");
    if (asset.assetType.category !== CATEGORY_BY_KIND[kind]) {
      throw new BadRequestError(
        `The selected asset is not a ${kind === "hypervisor" ? "hypervisor" : "virtual machine"}. Choose an asset of the correct type.`,
      );
    }
    if (input.assetCode !== undefined || input.assetCategory !== undefined) {
      await db.asset.update({
        where: { id: asset.id },
        data: {
          ...(input.assetCode !== undefined ? { assetCode: input.assetCode ?? null } : {}),
          ...(input.assetCategory !== undefined ? { assetCategory: input.assetCategory ?? null } : {}),
        },
      });
    }
    return asset.id;
  }

  if (!input.hostname) {
    throw new BadRequestError("Select an existing asset or provide a hostname so a new asset can be created");
  }

  return createAssetForModule(
    {
      assetTypeSlug: CATEGORY_BY_KIND[kind],
      hostname: input.hostname,
      displayName: input.displayName ?? input.hostname,
      managementIp: input.managementIp ?? null,
      environmentId: input.environmentId ?? null,
      locationId: input.locationId ?? null,
      assetCode: input.assetCode ?? null,
      assetCategory: input.assetCategory ?? null,
    },
    db,
  );
}

async function assertAssetLinkFree(
  db: Tx | typeof prisma,
  kind: keyof typeof CATEGORY_BY_KIND,
  assetId: string,
  excludeId?: string,
): Promise<void> {
  if (kind === "hypervisor") {
    const existing = await db.hypervisor.findUnique({ where: { assetId }, select: { id: true } });
    if (existing && existing.id !== excludeId) {
      throw new ConflictError("This asset is already registered as an ESXi host");
    }
    return;
  }
  const existing = await db.virtualMachine.findUnique({ where: { assetId }, select: { id: true } });
  if (existing && existing.id !== excludeId) {
    throw new ConflictError("This asset is already registered as a virtual machine");
  }
}

async function assertManagerNameFree(db: Tx | typeof prisma, name: string, excludeId?: string): Promise<void> {
  const existing = await db.virtualizationManager.findFirst({
    where: { name, deletedAt: null, ...(excludeId ? { id: { not: excludeId } } : {}) },
    select: { id: true },
  });
  if (existing) throw new ConflictError(`A vCenter named "${name}" already exists`);
}

async function assertUniqueMoRef(
  db: Tx | typeof prisma,
  table: "datacenter" | "cluster" | "hypervisor" | "datastore",
  scope: { managerId?: string | null; datacenterId?: string | null },
  moRefId: string | null | undefined,
  excludeId?: string,
): Promise<void> {
  if (!moRefId) return;

  const candidate =
    table === "datacenter" || table === "cluster" || table === "hypervisor" || table === "datastore"
      ? await (async () => {
          if (table === "datacenter" && scope.managerId) {
            return db.datacenter.findFirst({
              where: { managerId: scope.managerId, moRefId, ...(excludeId ? { id: { not: excludeId } } : {}) },
              select: { id: true },
            });
          }
          if (table === "cluster" && scope.datacenterId) {
            return db.cluster.findFirst({
              where: { datacenterId: scope.datacenterId, moRefId, ...(excludeId ? { id: { not: excludeId } } : {}) },
              select: { id: true },
            });
          }
          if (table === "hypervisor" && scope.managerId) {
            return db.hypervisor.findFirst({
              where: { managerId: scope.managerId, moRefId, ...(excludeId ? { id: { not: excludeId } } : {}) },
              select: { id: true },
            });
          }
          if (table === "datastore" && scope.managerId) {
            return db.datastore.findFirst({
              where: { managerId: scope.managerId, moRefId, ...(excludeId ? { id: { not: excludeId } } : {}) },
              select: { id: true },
            });
          }
          return null;
        })()
      : null;

  if (candidate) {
    throw new ConflictError(`MoRef ID "${moRefId}" is already used by another ${table} in this scope`);
  }
}

/** Keeps the denormalised vmCount / hostCount columns accurate. */
async function refreshHostCounters(tx: Tx, hypervisorId: string | null | undefined, clusterId: string | null | undefined) {
  if (hypervisorId) {
    const vmCount = await tx.virtualMachine.count({ where: { hypervisorId } });
    await tx.hypervisor.update({ where: { id: hypervisorId }, data: { vmCount } });
  }
  if (clusterId) {
    const hostCount = await tx.hypervisor.count({ where: { clusterId } });
    await tx.cluster.update({ where: { id: clusterId }, data: { hostCount } });
  }
}

// ---------------------------------------------------------------------------
// vCenter managers
// ---------------------------------------------------------------------------

export async function createManager(input: Record<string, unknown>, actor: AuditActor, req: Request) {
  const manager = await prisma.$transaction(async (tx) => {
    await assertManagerNameFree(tx, input.name as string);

    const created = await tx.virtualizationManager.create({
      data: {
        name: input.name as string,
        endpoint: input.endpoint as string,
        version: (input.version as string | null) ?? null,
        managementIp: (input.managementIp as string | null) ?? null,
        integrationId: (input.integrationId as string | null) ?? null,
        connectionStatus: (input.connectionStatus as never) ?? "unknown",
      },
      include: managerInclude,
    });

    await recordAudit({
      action: "vmware.manager_created",
      entityType: "virtualizationManager",
      entityId: created.id,
      changes: { name: created.name, endpoint: created.endpoint },
      actor,
      req,
      tx,
    });
    return created;
  });

  return manager;
}

export async function updateManager(id: string, input: Record<string, unknown>, actor: AuditActor, req: Request) {
  const existing = await prisma.virtualizationManager.findFirst({ where: { id, deletedAt: null } });
  if (!existing) throw new NotFoundError("vCenter");

  if (input.name && input.name !== existing.name) {
    await assertManagerNameFree(prisma, input.name as string, id);
  }

  const manager = await prisma.virtualizationManager.update({
    where: { id },
    data: {
      ...(input.name !== undefined ? { name: input.name as string } : {}),
      ...(input.endpoint !== undefined ? { endpoint: input.endpoint as string } : {}),
      ...(input.version !== undefined ? { version: (input.version as string | null) ?? null } : {}),
      ...(input.managementIp !== undefined ? { managementIp: (input.managementIp as string | null) ?? null } : {}),
      ...(input.integrationId !== undefined ? { integrationId: (input.integrationId as string | null) ?? null } : {}),
      ...(input.connectionStatus !== undefined ? { connectionStatus: input.connectionStatus as never } : {}),
    },
    include: managerInclude,
  });

  await recordAudit({ action: "vmware.manager_updated", entityType: "virtualizationManager", entityId: id, changes: input, actor, req });
  return manager;
}

export async function deleteManager(id: string, actor: AuditActor, req: Request) {
  const existing = await prisma.virtualizationManager.findFirst({
    where: { id, deletedAt: null },
    include: {
      _count: { select: { datacenters: true, hypervisors: true, virtualMachines: true, datastores: true } },
    },
  });
  if (!existing) throw new NotFoundError("vCenter");

  const { datacenters, hypervisors, virtualMachines, datastores } = existing._count;
  if (datacenters + hypervisors + virtualMachines + datastores > 0) {
    throw new ConflictError("Remove the datacenters, hosts, virtual machines and datastores before deleting this vCenter");
  }

  await prisma.virtualizationManager.update({ where: { id }, data: { deletedAt: new Date() } });
  await recordAudit({
    action: "vmware.manager_deleted",
    entityType: "virtualizationManager",
    entityId: id,
    changes: { name: existing.name },
    actor,
    req,
  });
}

// ---------------------------------------------------------------------------
// Datacenters
// ---------------------------------------------------------------------------

export async function createDatacenter(input: Record<string, unknown>, actor: AuditActor, req: Request) {
  return prisma.$transaction(async (tx) => {
    await assertManagerExists(tx, input.managerId as string);
    await assertUniqueMoRef(tx, "datacenter", { managerId: input.managerId as string }, input.moRefId as string | undefined);

    const datacenter = await tx.datacenter.create({
      data: {
        managerId: input.managerId as string,
        name: input.name as string,
        moRefId: (input.moRefId as string | null) ?? null,
      },
      include: datacenterInclude,
    });

    await recordAudit({
      action: "vmware.datacenter_created",
      entityType: "datacenter",
      entityId: datacenter.id,
      changes: { name: datacenter.name, managerId: datacenter.managerId },
      actor,
      req,
      tx,
    });
    return datacenter;
  });
}

export async function updateDatacenter(id: string, input: Record<string, unknown>, actor: AuditActor, req: Request) {
  const existing = await prisma.datacenter.findUnique({ where: { id } });
  if (!existing) throw new NotFoundError("Datacenter");

  if (input.moRefId !== undefined && input.moRefId !== existing.moRefId) {
    await assertUniqueMoRef(prisma, "datacenter", { managerId: existing.managerId }, input.moRefId as string | null, id);
  }

  const datacenter = await prisma.datacenter.update({
    where: { id },
    data: {
      ...(input.name !== undefined ? { name: input.name as string } : {}),
      ...(input.moRefId !== undefined ? { moRefId: (input.moRefId as string | null) ?? null } : {}),
    },
    include: datacenterInclude,
  });
  await recordAudit({ action: "vmware.datacenter_updated", entityType: "datacenter", entityId: id, changes: input, actor, req });
  return datacenter;
}

export async function deleteDatacenter(id: string, actor: AuditActor, req: Request) {
  const existing = await prisma.datacenter.findUnique({ where: { id }, include: { _count: { select: { clusters: true } } } });
  if (!existing) throw new NotFoundError("Datacenter");
  if (existing._count.clusters > 0) {
    throw new ConflictError("Delete the clusters in this datacenter first");
  }
  await prisma.datacenter.delete({ where: { id } });
  await recordAudit({ action: "vmware.datacenter_deleted", entityType: "datacenter", entityId: id, changes: { name: existing.name }, actor, req });
}

// ---------------------------------------------------------------------------
// Clusters
// ---------------------------------------------------------------------------

export async function createCluster(input: Record<string, unknown>, actor: AuditActor, req: Request) {
  return prisma.$transaction(async (tx) => {
    await assertDatacenterExists(tx, input.datacenterId as string);
    await assertUniqueMoRef(tx, "cluster", { datacenterId: input.datacenterId as string }, input.moRefId as string | undefined);

    const cluster = await tx.cluster.create({
      data: {
        datacenterId: input.datacenterId as string,
        name: input.name as string,
        moRefId: (input.moRefId as string | null) ?? null,
        haEnabled: (input.haEnabled as boolean) ?? false,
        drsEnabled: (input.drsEnabled as boolean) ?? false,
        cpuCores: (input.cpuCores as number | null) ?? null,
        memoryMb: (input.memoryMb as number | null) ?? null,
      },
      include: clusterInclude,
    });

    await recordAudit({
      action: "vmware.cluster_created",
      entityType: "cluster",
      entityId: cluster.id,
      changes: { name: cluster.name, datacenterId: cluster.datacenterId },
      actor,
      req,
      tx,
    });
    return cluster;
  });
}

export async function updateCluster(id: string, input: Record<string, unknown>, actor: AuditActor, req: Request) {
  const existing = await prisma.cluster.findUnique({ where: { id } });
  if (!existing) throw new NotFoundError("Cluster");

  if (input.moRefId !== undefined && input.moRefId !== existing.moRefId) {
    await assertUniqueMoRef(prisma, "cluster", { datacenterId: existing.datacenterId }, input.moRefId as string | null, id);
  }

  const cluster = await prisma.cluster.update({
    where: { id },
    data: {
      ...(input.name !== undefined ? { name: input.name as string } : {}),
      ...(input.moRefId !== undefined ? { moRefId: (input.moRefId as string | null) ?? null } : {}),
      ...(input.haEnabled !== undefined ? { haEnabled: input.haEnabled as boolean } : {}),
      ...(input.drsEnabled !== undefined ? { drsEnabled: input.drsEnabled as boolean } : {}),
      ...(input.cpuCores !== undefined ? { cpuCores: (input.cpuCores as number | null) ?? null } : {}),
      ...(input.memoryMb !== undefined ? { memoryMb: (input.memoryMb as number | null) ?? null } : {}),
    },
    include: clusterInclude,
  });
  await recordAudit({ action: "vmware.cluster_updated", entityType: "cluster", entityId: id, changes: input, actor, req });
  return cluster;
}

export async function deleteCluster(id: string, actor: AuditActor, req: Request) {
  const existing = await prisma.cluster.findUnique({
    where: { id },
    include: { _count: { select: { hypervisors: true, virtualMachines: true, datastores: true } } },
  });
  if (!existing) throw new NotFoundError("Cluster");
  const { hypervisors, virtualMachines, datastores } = existing._count;
  if (hypervisors + virtualMachines + datastores > 0) {
    throw new ConflictError("Remove the hosts, virtual machines and datastores from this cluster first");
  }
  await prisma.cluster.delete({ where: { id } });
  await recordAudit({ action: "vmware.cluster_deleted", entityType: "cluster", entityId: id, changes: { name: existing.name }, actor, req });
}

// ---------------------------------------------------------------------------
// ESXi hosts
// ---------------------------------------------------------------------------

export async function createHost(input: Record<string, unknown>, actor: AuditActor, req: Request) {
  return prisma.$transaction(async (tx) => {
    await assertManagerExists(tx, input.managerId as string | null);
    await assertClusterExists(tx, input.clusterId as string | null);
    await assertUniqueMoRef(tx, "hypervisor", { managerId: input.managerId as string | null }, input.moRefId as string | undefined);

    const assetId = await resolveAsset(tx, "hypervisor", {
      assetId: input.assetId as string | null,
      hostname: input.hostname as string | null,
      displayName: input.displayName as string | null,
      managementIp: input.managementIp as string | null,
      environmentId: input.environmentId as string | null,
      locationId: input.locationId as string | null,
      assetCode: input.assetCode as string | null | undefined,
      assetCategory: input.assetCategory as string | null | undefined,
    });
    await assertAssetLinkFree(tx, "hypervisor", assetId);

    const host = await tx.hypervisor.create({
      data: {
        assetId,
        managerId: (input.managerId as string | null) ?? null,
        clusterId: (input.clusterId as string | null) ?? null,
        version: (input.version as string | null) ?? null,
        buildNumber: (input.buildNumber as string | null) ?? null,
        connectionState: (input.connectionState as never) ?? "unknown",
        cpuModel: (input.cpuModel as string | null) ?? null,
        cpuCores: (input.cpuCores as number | null) ?? null,
        memoryMb: (input.memoryMb as number | null) ?? null,
        moRefId: (input.moRefId as string | null) ?? null,
      },
      include: hostInclude,
    });

    if (host.clusterId) await refreshHostCounters(tx, null, host.clusterId);

    await recordAudit({
      action: "vmware.host_created",
      entityType: "hypervisor",
      entityId: host.id,
      changes: { assetId, clusterId: host.clusterId, version: host.version },
      actor,
      req,
      tx,
    });
    return host;
  });
}

export async function updateHost(id: string, input: Record<string, unknown>, actor: AuditActor, req: Request) {
  const existing = await prisma.hypervisor.findUnique({ where: { id } });
  if (!existing) throw new NotFoundError("ESXi host");

  return prisma.$transaction(async (tx) => {
    await assertManagerExists(tx, input.managerId as string | null);
    await assertClusterExists(tx, input.clusterId as string | null);
    if (input.moRefId !== undefined && input.moRefId !== existing.moRefId) {
      await assertUniqueMoRef(tx, "hypervisor", { managerId: (input.managerId as string | null) ?? existing.managerId }, input.moRefId as string | null, id);
    }

    let assetId = existing.assetId;
    if (input.assetId !== undefined || input.hostname || input.assetCode !== undefined || input.assetCategory !== undefined) {
      assetId = await resolveAsset(tx, "hypervisor", {
        assetId: (input.assetId as string | null | undefined) ?? existing.assetId,
        hostname: input.hostname as string | null,
        displayName: input.displayName as string | null,
        managementIp: input.managementIp as string | null,
        environmentId: input.environmentId as string | null,
        locationId: input.locationId as string | null,
        assetCode: input.assetCode as string | null | undefined,
        assetCategory: input.assetCategory as string | null | undefined,
      });
      await assertAssetLinkFree(tx, "hypervisor", assetId, id);
    }

    const host = await tx.hypervisor.update({
      where: { id },
      data: {
        assetId,
        ...(input.managerId !== undefined ? { managerId: (input.managerId as string | null) ?? null } : {}),
        ...(input.clusterId !== undefined ? { clusterId: (input.clusterId as string | null) ?? null } : {}),
        ...(input.version !== undefined ? { version: (input.version as string | null) ?? null } : {}),
        ...(input.buildNumber !== undefined ? { buildNumber: (input.buildNumber as string | null) ?? null } : {}),
        ...(input.connectionState !== undefined ? { connectionState: input.connectionState as never } : {}),
        ...(input.cpuModel !== undefined ? { cpuModel: (input.cpuModel as string | null) ?? null } : {}),
        ...(input.cpuCores !== undefined ? { cpuCores: (input.cpuCores as number | null) ?? null } : {}),
        ...(input.memoryMb !== undefined ? { memoryMb: (input.memoryMb as number | null) ?? null } : {}),
        ...(input.moRefId !== undefined ? { moRefId: (input.moRefId as string | null) ?? null } : {}),
      },
      include: hostInclude,
    });

    await refreshHostCounters(tx, null, existing.clusterId);
    if (host.clusterId && host.clusterId !== existing.clusterId) {
      await refreshHostCounters(tx, null, host.clusterId);
    }

    await recordAudit({ action: "vmware.host_updated", entityType: "hypervisor", entityId: id, changes: input, actor, req, tx });
    return host;
  });
}

export async function deleteHost(
  id: string,
  options: { deleteAsset: boolean },
  actor: AuditActor,
  req: Request,
) {
  const existing = await prisma.hypervisor.findUnique({
    where: { id },
    include: { asset: { select: { id: true, hostname: true } }, _count: { select: { virtualMachines: true } } },
  });
  if (!existing) throw new NotFoundError("ESXi host");
  if (existing._count.virtualMachines > 0) {
    throw new ConflictError("Move or delete the virtual machines on this host first");
  }

  await prisma.$transaction(async (tx) => {
    await tx.hypervisor.delete({ where: { id } });
    if (options.deleteAsset) {
      await tx.asset.update({
        where: { id: existing.asset.id },
        data: { deletedAt: new Date(), status: "archived", archivedAt: new Date() },
      });
    }
    if (existing.clusterId) await refreshHostCounters(tx, null, existing.clusterId);
    await recordAudit({
      action: "vmware.host_deleted",
      entityType: "hypervisor",
      entityId: id,
      changes: { assetId: existing.asset.id, assetDeleted: options.deleteAsset },
      actor,
      req,
      tx,
    });
  });
}

// ---------------------------------------------------------------------------
// Virtual machines
// ---------------------------------------------------------------------------

async function assertVirtualMachineUniqueness(
  db: Tx | typeof prisma,
  input: { biosUuid?: string | null; instanceUuid?: string | null; moRefId?: string | null; managerId?: string | null },
  excludeId?: string,
): Promise<void> {
  if (input.biosUuid) {
    const existing = await db.virtualMachine.findFirst({
      where: { biosUuid: input.biosUuid, ...(excludeId ? { id: { not: excludeId } } : {}) },
      select: { id: true },
    });
    if (existing) throw new ConflictError("A virtual machine with this BIOS UUID already exists");
  }
  if (input.instanceUuid) {
    const existing = await db.virtualMachine.findFirst({
      where: { instanceUuid: input.instanceUuid, ...(excludeId ? { id: { not: excludeId } } : {}) },
      select: { id: true },
    });
    if (existing) throw new ConflictError("A virtual machine with this instance UUID already exists");
  }
  if (input.moRefId && input.managerId) {
    const existing = await db.virtualMachine.findFirst({
      where: { moRefId: input.moRefId, managerId: input.managerId, ...(excludeId ? { id: { not: excludeId } } : {}) },
      select: { id: true },
    });
    if (existing) throw new ConflictError("A virtual machine with this MoRef ID already exists for this vCenter");
  }
}

export async function createVirtualMachine(input: Record<string, unknown>, actor: AuditActor, req: Request) {
  return prisma.$transaction(async (tx) => {
    await assertManagerExists(tx, input.managerId as string | null);
    await assertClusterExists(tx, input.clusterId as string | null);
    await assertHypervisorExists(tx, input.hypervisorId as string | null);

    const assetId = await resolveAsset(tx, "virtual_machine", {
      assetId: input.assetId as string | null,
      hostname: input.hostname as string | null,
      displayName: input.displayName as string | null,
      managementIp: input.managementIp as string | null,
      environmentId: input.environmentId as string | null,
      locationId: input.locationId as string | null,
      assetCode: input.assetCode as string | null | undefined,
      assetCategory: input.assetCategory as string | null | undefined,
    });
    await assertAssetLinkFree(tx, "virtual_machine", assetId);
    await assertVirtualMachineUniqueness(tx, {
      biosUuid: input.biosUuid as string | null,
      instanceUuid: input.instanceUuid as string | null,
      moRefId: input.moRefId as string | null,
      managerId: input.managerId as string | null,
    });

    const datastoreIds = (input.datastoreIds as string[] | undefined) ?? [];

    const vm = await tx.virtualMachine.create({
      data: {
        assetId,
        managerId: (input.managerId as string | null) ?? null,
        clusterId: (input.clusterId as string | null) ?? null,
        hypervisorId: (input.hypervisorId as string | null) ?? null,
        guestOs: (input.guestOs as string | null) ?? null,
        guestOsVersion: (input.guestOsVersion as string | null) ?? null,
        powerState: (input.powerState as never) ?? "unknown",
        vcpu: (input.vcpu as number | null) ?? null,
        memoryMb: (input.memoryMb as number | null) ?? null,
        provisionedDiskBytes:
          input.provisionedDiskBytes !== undefined && input.provisionedDiskBytes !== null
            ? BigInt(input.provisionedDiskBytes as number)
            : null,
        usedDiskBytes:
          input.usedDiskBytes !== undefined && input.usedDiskBytes !== null ? BigInt(input.usedDiskBytes as number) : null,
        biosUuid: (input.biosUuid as string | null) ?? null,
        instanceUuid: (input.instanceUuid as string | null) ?? null,
        moRefId: (input.moRefId as string | null) ?? null,
        toolsStatus: (input.toolsStatus as string | null) ?? null,
        ...(datastoreIds.length > 0
          ? { datastores: { create: datastoreIds.map((datastoreId) => ({ datastoreId })) } }
          : {}),
      },
      include: vmInclude,
    });

    await refreshHostCounters(tx, vm.hypervisorId, null);

    await recordAudit({
      action: "vmware.vm_created",
      entityType: "virtualMachine",
      entityId: vm.id,
      changes: { assetId, hypervisorId: vm.hypervisorId, powerState: vm.powerState },
      actor,
      req,
      tx,
    });
    return vm;
  });
}

export async function updateVirtualMachine(id: string, input: Record<string, unknown>, actor: AuditActor, req: Request) {
  const existing = await prisma.virtualMachine.findUnique({ where: { id } });
  if (!existing) throw new NotFoundError("Virtual machine");

  return prisma.$transaction(async (tx) => {
    await assertManagerExists(tx, input.managerId as string | null);
    await assertClusterExists(tx, input.clusterId as string | null);
    await assertHypervisorExists(tx, input.hypervisorId as string | null);

    let assetId = existing.assetId;
    if (input.assetId !== undefined || input.hostname || input.assetCode !== undefined || input.assetCategory !== undefined) {
      assetId = await resolveAsset(tx, "virtual_machine", {
        assetId: (input.assetId as string | null | undefined) ?? existing.assetId,
        hostname: input.hostname as string | null,
        displayName: input.displayName as string | null,
        managementIp: input.managementIp as string | null,
        environmentId: input.environmentId as string | null,
        locationId: input.locationId as string | null,
        assetCode: input.assetCode as string | null | undefined,
        assetCategory: input.assetCategory as string | null | undefined,
      });
      await assertAssetLinkFree(tx, "virtual_machine", assetId, id);
    }

    await assertVirtualMachineUniqueness(
      tx,
      {
        biosUuid: input.biosUuid as string | null,
        instanceUuid: input.instanceUuid as string | null,
        moRefId: input.moRefId as string | null,
        managerId: (input.managerId as string | null) ?? existing.managerId,
      },
      id,
    );

    if (Array.isArray(input.datastoreIds)) {
      const datastoreIds = input.datastoreIds as string[];
      await tx.vMDataStore.deleteMany({ where: { virtualMachineId: id } });
      if (datastoreIds.length > 0) {
        await tx.vMDataStore.createMany({
          data: datastoreIds.map((datastoreId) => ({ virtualMachineId: id, datastoreId })),
          skipDuplicates: true,
        });
      }
    }

    const vm = await tx.virtualMachine.update({
      where: { id },
      data: {
        assetId,
        ...(input.managerId !== undefined ? { managerId: (input.managerId as string | null) ?? null } : {}),
        ...(input.clusterId !== undefined ? { clusterId: (input.clusterId as string | null) ?? null } : {}),
        ...(input.hypervisorId !== undefined ? { hypervisorId: (input.hypervisorId as string | null) ?? null } : {}),
        ...(input.guestOs !== undefined ? { guestOs: (input.guestOs as string | null) ?? null } : {}),
        ...(input.guestOsVersion !== undefined ? { guestOsVersion: (input.guestOsVersion as string | null) ?? null } : {}),
        ...(input.powerState !== undefined ? { powerState: input.powerState as never } : {}),
        ...(input.vcpu !== undefined ? { vcpu: (input.vcpu as number | null) ?? null } : {}),
        ...(input.memoryMb !== undefined ? { memoryMb: (input.memoryMb as number | null) ?? null } : {}),
        ...(input.provisionedDiskBytes !== undefined
          ? {
              provisionedDiskBytes:
                input.provisionedDiskBytes !== null ? BigInt(input.provisionedDiskBytes as number) : null,
            }
          : {}),
        ...(input.usedDiskBytes !== undefined
          ? { usedDiskBytes: input.usedDiskBytes !== null ? BigInt(input.usedDiskBytes as number) : null }
          : {}),
        ...(input.biosUuid !== undefined ? { biosUuid: (input.biosUuid as string | null) ?? null } : {}),
        ...(input.instanceUuid !== undefined ? { instanceUuid: (input.instanceUuid as string | null) ?? null } : {}),
        ...(input.moRefId !== undefined ? { moRefId: (input.moRefId as string | null) ?? null } : {}),
        ...(input.toolsStatus !== undefined ? { toolsStatus: (input.toolsStatus as string | null) ?? null } : {}),
      },
      include: vmInclude,
    });

    await refreshHostCounters(tx, existing.hypervisorId, null);
    if (vm.hypervisorId && vm.hypervisorId !== existing.hypervisorId) {
      await refreshHostCounters(tx, vm.hypervisorId, null);
    }

    await recordAudit({ action: "vmware.vm_updated", entityType: "virtualMachine", entityId: id, changes: input, actor, req, tx });
    return vm;
  });
}

export async function deleteVirtualMachine(
  id: string,
  options: { deleteAsset: boolean },
  actor: AuditActor,
  req: Request,
) {
  const existing = await prisma.virtualMachine.findUnique({
    where: { id },
    include: { asset: { select: { id: true, hostname: true } } },
  });
  if (!existing) throw new NotFoundError("Virtual machine");

  await prisma.$transaction(async (tx) => {
    await tx.virtualMachine.delete({ where: { id } });
    if (options.deleteAsset) {
      await tx.asset.update({
        where: { id: existing.asset.id },
        data: { deletedAt: new Date(), status: "archived", archivedAt: new Date() },
      });
    }
    await refreshHostCounters(tx, existing.hypervisorId, null);
    await recordAudit({
      action: "vmware.vm_deleted",
      entityType: "virtualMachine",
      entityId: id,
      changes: { assetId: existing.asset.id, assetDeleted: options.deleteAsset },
      actor,
      req,
      tx,
    });
  });
}

// ---------------------------------------------------------------------------
// Datastores
// ---------------------------------------------------------------------------

function datastoreCapacity(input: Record<string, unknown>, fallback?: { totalBytes: bigint; usedBytes: bigint }) {
  const totalBytes =
    input.capacityBytes !== undefined && input.capacityBytes !== null
      ? Number(input.capacityBytes)
      : Number(fallback?.totalBytes ?? 0);
  const usedBytes =
    input.usedBytes !== undefined && input.usedBytes !== null ? Number(input.usedBytes) : Number(fallback?.usedBytes ?? 0);
  return capacity({
    totalBytes,
    usedBytes,
    freeBytes: input.freeBytes !== undefined ? (input.freeBytes as number | null) : undefined,
  });
}

export async function createDatastore(input: Record<string, unknown>, actor: AuditActor, req: Request) {
  return prisma.$transaction(async (tx) => {
    await assertManagerExists(tx, input.managerId as string | null);
    await assertClusterExists(tx, input.clusterId as string | null);
    await assertUniqueMoRef(tx, "datastore", { managerId: input.managerId as string | null }, input.moRefId as string | undefined);

    const computed = datastoreCapacity(input);

    const datastore = await tx.datastore.create({
      data: {
        assetId: (input.assetId as string | null) ?? null,
        managerId: (input.managerId as string | null) ?? null,
        clusterId: (input.clusterId as string | null) ?? null,
        name: input.name as string,
        type: (input.type as string | null) ?? null,
        accessType: (input.accessType as string | null) ?? null,
        capacityBytes: computed.totalBytes,
        usedBytes: computed.usedBytes,
        freeBytes: computed.freeBytes,
        usagePercent: computed.usagePercent,
        moRefId: (input.moRefId as string | null) ?? null,
      },
      include: datastoreInclude,
    });

    await tx.capacitySnapshot.create({
      data: {
        entityType: "datastore",
        entityId: datastore.id,
        totalBytes: computed.totalBytes,
        usedBytes: computed.usedBytes,
        freeBytes: computed.freeBytes,
        usagePercent: computed.usagePercent,
      },
    });

    await recordAudit({
      action: "vmware.datastore_created",
      entityType: "datastore",
      entityId: datastore.id,
      changes: { name: datastore.name, capacityBytes: datastore.capacityBytes.toString() },
      actor,
      req,
      tx,
    });
    return datastore;
  });
}

export async function updateDatastore(id: string, input: Record<string, unknown>, actor: AuditActor, req: Request) {
  const existing = await prisma.datastore.findUnique({ where: { id } });
  if (!existing) throw new NotFoundError("Datastore");

  return prisma.$transaction(async (tx) => {
    await assertManagerExists(tx, input.managerId as string | null);
    await assertClusterExists(tx, input.clusterId as string | null);
    if (input.moRefId !== undefined && input.moRefId !== existing.moRefId) {
      await assertUniqueMoRef(
        tx,
        "datastore",
        { managerId: (input.managerId as string | null) ?? existing.managerId },
        input.moRefId as string | null,
        id,
      );
    }

    const capacityChanged =
      input.capacityBytes !== undefined || input.usedBytes !== undefined || input.freeBytes !== undefined;
    const computed = capacityChanged
      ? datastoreCapacity(input, { totalBytes: existing.capacityBytes, usedBytes: existing.usedBytes })
      : null;

    const datastore = await tx.datastore.update({
      where: { id },
      data: {
        ...(input.name !== undefined ? { name: input.name as string } : {}),
        ...(input.type !== undefined ? { type: (input.type as string | null) ?? null } : {}),
        ...(input.accessType !== undefined ? { accessType: (input.accessType as string | null) ?? null } : {}),
        ...(input.assetId !== undefined ? { assetId: (input.assetId as string | null) ?? null } : {}),
        ...(input.managerId !== undefined ? { managerId: (input.managerId as string | null) ?? null } : {}),
        ...(input.clusterId !== undefined ? { clusterId: (input.clusterId as string | null) ?? null } : {}),
        ...(input.moRefId !== undefined ? { moRefId: (input.moRefId as string | null) ?? null } : {}),
        ...(computed
          ? {
              capacityBytes: computed.totalBytes,
              usedBytes: computed.usedBytes,
              freeBytes: computed.freeBytes,
              usagePercent: computed.usagePercent,
            }
          : {}),
      },
      include: datastoreInclude,
    });

    if (computed) {
      await tx.capacitySnapshot.create({
        data: {
          entityType: "datastore",
          entityId: id,
          totalBytes: computed.totalBytes,
          usedBytes: computed.usedBytes,
          freeBytes: computed.freeBytes,
          usagePercent: computed.usagePercent,
        },
      });
    }

    await recordAudit({ action: "vmware.datastore_updated", entityType: "datastore", entityId: id, changes: input, actor, req, tx });
    return datastore;
  });
}

export async function deleteDatastore(id: string, actor: AuditActor, req: Request) {
  const existing = await prisma.datastore.findUnique({ where: { id }, include: { _count: { select: { vms: true } } } });
  if (!existing) throw new NotFoundError("Datastore");
  if (existing._count.vms > 0) {
    throw new ConflictError("Detach the virtual machines from this datastore first");
  }
  await prisma.datastore.delete({ where: { id } });
  await recordAudit({ action: "vmware.datastore_deleted", entityType: "datastore", entityId: id, changes: { name: existing.name }, actor, req });
}
