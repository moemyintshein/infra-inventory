import type { HealthStatus, Prisma } from "@prisma/client";
import type { Request } from "express";
import { buildMeta, type ListMeta } from "@infravault/shared";
import { prisma } from "../../lib/prisma";
import { BadRequestError, ConflictError, NotFoundError } from "../../lib/errors";
import { recordAudit, type AuditActor } from "../../lib/audit";
import { buildOrderBy, contains, type OrderBy } from "../../lib/query";
import { capacity, createAssetForModule, hostnameFromName } from "../../lib/asset-link";
import { deriveStorageHealth } from "../../lib/storage-health";

const systemInclude = {
  asset: { select: { id: true, hostname: true, status: true } },
  environment: { select: { id: true, name: true, color: true } },
  location: { select: { id: true, name: true } },
  integration: { select: { id: true, name: true, type: true } },
  _count: { select: { pools: true, volumes: true } },
} satisfies Prisma.StorageSystemInclude;

const systemDetailInclude = {
  ...systemInclude,
  pools: { orderBy: { name: "asc" }, include: { _count: { select: { volumes: true } } } },
  volumes: {
    orderBy: { name: "asc" },
    include: { storagePool: { select: { id: true, name: true } }, mappings: true },
  },
} satisfies Prisma.StorageSystemInclude;

export interface StorageFilters {
  page: number;
  pageSize: number;
  sort?: string;
  q?: string;
  vendor?: string;
  adapter?: string;
  healthStatus?: string;
  environmentId?: string;
  locationId?: string;
}

const SORTABLE = ["name", "vendor", "usagePercent", "totalBytes", "createdAt", "updatedAt", "healthStatus"];

export async function listStorageSystems(filters: StorageFilters): Promise<{ items: unknown[]; meta: ListMeta }> {
  const where: Prisma.StorageSystemWhereInput = {
    deletedAt: null,
    // A storage system whose asset was removed is not part of inventory any more.
    AND: [
      { OR: [{ assetId: null }, { asset: { deletedAt: null } }] },
      ...(filters.q
        ? [
            {
              OR: [
                { name: contains(filters.q) },
                { vendor: contains(filters.q) },
                { model: contains(filters.q) },
                { serialNumber: contains(filters.q) },
                { managementIp: contains(filters.q) },
              ],
            },
          ]
        : []),
    ],
    ...(filters.vendor ? { vendor: contains(filters.vendor) } : {}),
    ...(filters.adapter ? { adapter: filters.adapter as never } : {}),
    ...(filters.healthStatus ? { healthStatus: filters.healthStatus as never } : {}),
    ...(filters.environmentId ? { environmentId: filters.environmentId } : {}),
    ...(filters.locationId ? { locationId: filters.locationId } : {}),
  };

  const orderBy: OrderBy = buildOrderBy(filters.sort, SORTABLE, { name: "asc" });
  const [total, items] = await prisma.$transaction([
    prisma.storageSystem.count({ where }),
    prisma.storageSystem.findMany({
      where,
      include: systemInclude,
      orderBy,
      skip: (filters.page - 1) * filters.pageSize,
      take: filters.pageSize,
    }),
  ]);
  return { items, meta: buildMeta(total, filters.page, filters.pageSize) };
}

export async function getStorageSystem(id: string) {
  const system = await prisma.storageSystem.findFirst({
    where: { id, deletedAt: null, AND: [{ OR: [{ assetId: null }, { asset: { deletedAt: null } }] }] },
    include: systemDetailInclude,
  });
  if (!system) throw new NotFoundError("Storage system");
  return system;
}

export async function createStorageSystem(input: Record<string, unknown>, actor: AuditActor, req: Request) {
  const name = input.name as string;

  // The asset and the storage record are created together: a rejected request
  // must not leave a duplicate asset behind (that is how orphan storage assets
  // used to accumulate when a name was already taken).
  return prisma.$transaction(async (tx) => {
    const duplicate = await tx.storageSystem.findFirst({ where: { name, deletedAt: null }, select: { id: true } });
    if (duplicate) {
      throw new ConflictError(
        `A storage system named "${name}" already exists. Remove the existing record before reusing the name.`,
        { existingStorageSystemId: duplicate.id },
      );
    }

    const assetId =
      (input.assetId as string | null) ??
      (await createAssetForModule(
        {
          assetTypeSlug: "storage_system",
          hostname: hostnameFromName(name, "storage"),
          displayName: name,
          manufacturer: input.vendor as string,
          model: (input.model as string) ?? null,
          serialNumber: (input.serialNumber as string) ?? null,
          managementIp: (input.managementIp as string) ?? null,
          environmentId: (input.environmentId as string) ?? null,
          locationId: (input.locationId as string) ?? null,
          description: (input.description as string) ?? null,
        },
        tx,
      ));

    const computed = capacity(input as never);
    const system = await tx.storageSystem.create({
      data: {
        assetId,
        name,
        vendor: input.vendor as string,
        model: (input.model as string) ?? null,
        serialNumber: (input.serialNumber as string) ?? null,
        managementIp: (input.managementIp as string) ?? null,
        firmwareVersion: (input.firmwareVersion as string) ?? null,
        environmentId: (input.environmentId as string | null) ?? null,
        locationId: (input.locationId as string | null) ?? null,
        totalBytes: computed.totalBytes,
        usedBytes: computed.usedBytes,
        freeBytes: computed.freeBytes,
        usagePercent: computed.usagePercent,
        physicalTotalBytes:
          input.physicalTotalBytes !== undefined && input.physicalTotalBytes !== null
            ? BigInt(input.physicalTotalBytes as number)
            : null,
        physicalUsedBytes:
          input.physicalUsedBytes !== undefined && input.physicalUsedBytes !== null
            ? BigInt(input.physicalUsedBytes as number)
            : null,
        healthStatus: deriveStorageHealth(
          computed.usagePercent,
          computed.totalBytes,
          (input.healthStatus as HealthStatus) ?? "unknown",
        ),
        adapter: (input.adapter as never) ?? "other",
        description: (input.description as string) ?? null,
      },
      include: systemInclude,
    });

    await recordAudit({
      action: "storage.system_created",
      entityType: "storageSystem",
      entityId: system.id,
      changes: { name: system.name, vendor: system.vendor, assetId },
      actor,
      req,
      tx,
    });
    return system;
  });
}

export async function updateStorageSystem(id: string, input: Record<string, unknown>, actor: AuditActor, req: Request) {
  const existing = await prisma.storageSystem.findFirst({ where: { id, deletedAt: null } });
  if (!existing) throw new NotFoundError("Storage system");

  const merged = {
    totalBytes: (input.totalBytes as number | undefined) ?? Number(existing.totalBytes),
    usedBytes: (input.usedBytes as number | undefined) ?? Number(existing.usedBytes),
    freeBytes: input.freeBytes as number | undefined,
  };
  const computed = capacity(merged);
  const capacityChanged =
    input.totalBytes !== undefined || input.usedBytes !== undefined || input.freeBytes !== undefined;

  const system = await prisma.storageSystem.update({
    where: { id },
    data: {
      ...(input.name !== undefined ? { name: input.name as string } : {}),
      ...(input.vendor !== undefined ? { vendor: input.vendor as string } : {}),
      ...(input.model !== undefined ? { model: (input.model as string) ?? null } : {}),
      ...(input.serialNumber !== undefined ? { serialNumber: (input.serialNumber as string) ?? null } : {}),
      ...(input.managementIp !== undefined ? { managementIp: (input.managementIp as string) ?? null } : {}),
      ...(input.firmwareVersion !== undefined ? { firmwareVersion: (input.firmwareVersion as string) ?? null } : {}),
      ...(input.environmentId !== undefined ? { environmentId: input.environmentId as string | null } : {}),
      ...(input.locationId !== undefined ? { locationId: input.locationId as string | null } : {}),
      ...(capacityChanged
        ? { totalBytes: computed.totalBytes, usedBytes: computed.usedBytes, freeBytes: computed.freeBytes, usagePercent: computed.usagePercent }
        : {}),
      ...(input.healthStatus !== undefined || capacityChanged || existing.healthStatus === "unknown"
        ? {
            healthStatus: deriveStorageHealth(
              computed.usagePercent,
              computed.totalBytes,
              (input.healthStatus as HealthStatus) ?? existing.healthStatus,
            ),
          }
        : {}),
      ...(input.adapter !== undefined ? { adapter: input.adapter as never } : {}),
      ...(input.description !== undefined ? { description: (input.description as string) ?? null } : {}),
    },
    include: systemInclude,
  });

  if (capacityChanged) {
    await prisma.capacitySnapshot.create({
      data: {
        entityType: "storage_system",
        entityId: id,
        totalBytes: computed.totalBytes,
        usedBytes: computed.usedBytes,
        freeBytes: computed.freeBytes,
        usagePercent: computed.usagePercent,
      },
    });
  }

  await recordAudit({ action: "storage.system_updated", entityType: "storageSystem", entityId: id, changes: input, actor, req });
  return system;
}

/**
 * Removes a storage system.
 *
 * Storage systems are asset-backed: the asset exists to represent the system in
 * the CMDB. By default the linked asset is archived with it so inventory does
 * not keep a phantom storage asset; pass `deleteAsset: false` to retain an
 * asset that is managed independently.
 */
export async function deleteStorageSystem(
  id: string,
  options: { deleteAsset: boolean },
  actor: AuditActor,
  req: Request,
) {
  const existing = await prisma.storageSystem.findFirst({ where: { id, deletedAt: null } });
  if (!existing) throw new NotFoundError("Storage system");

  await prisma.$transaction(async (tx) => {
    await tx.storageSystem.update({ where: { id }, data: { deletedAt: new Date() } });
    if (options.deleteAsset && existing.assetId) {
      await tx.asset.update({
        where: { id: existing.assetId },
        data: { deletedAt: new Date(), status: "archived", archivedAt: new Date() },
      });
    }
    await recordAudit({
      action: "storage.system_deleted",
      entityType: "storageSystem",
      entityId: id,
      changes: { name: existing.name, assetId: existing.assetId, assetDeleted: options.deleteAsset },
      actor,
      req,
      tx,
    });
  });
}

// ---------------------------------------------------------------------------
// Pools
// ---------------------------------------------------------------------------

export async function listPools(filters: { storageSystemId?: string; q?: string }) {
  return prisma.storagePool.findMany({
    where: {
      ...(filters.storageSystemId ? { storageSystemId: filters.storageSystemId } : {}),
      ...(filters.q ? { name: contains(filters.q) } : {}),
      storageSystem: { deletedAt: null },
    },
    include: {
      storageSystem: { select: { id: true, name: true, vendor: true } },
      _count: { select: { volumes: true } },
    },
    orderBy: [{ storageSystemId: "asc" }, { name: "asc" }],
  });
}

export async function createPool(input: Record<string, unknown>, actor: AuditActor, req: Request) {
  const system = await prisma.storageSystem.findFirst({ where: { id: input.storageSystemId as string, deletedAt: null } });
  if (!system) throw new BadRequestError("The selected storage system does not exist");

  const computed = capacity(input as never);
  const pool = await prisma.storagePool.create({
    data: {
      storageSystemId: system.id,
      name: input.name as string,
      externalId: (input.externalId as string) ?? null,
      poolType: (input.poolType as string) ?? null,
      totalBytes: computed.totalBytes,
      usedBytes: computed.usedBytes,
      freeBytes: computed.freeBytes,
      usagePercent: computed.usagePercent,
      healthStatus: deriveStorageHealth(
        computed.usagePercent,
        computed.totalBytes,
        (input.healthStatus as HealthStatus) ?? "unknown",
      ),
    },
  });
  await recordAudit({ action: "storage.pool_created", entityType: "storagePool", entityId: pool.id, changes: { name: pool.name }, actor, req });
  return pool;
}

export async function updatePool(id: string, input: Record<string, unknown>, actor: AuditActor, req: Request) {
  const existing = await prisma.storagePool.findUnique({ where: { id } });
  if (!existing) throw new NotFoundError("Storage pool");

  const computed = capacity({
    totalBytes: (input.totalBytes as number | undefined) ?? Number(existing.totalBytes),
    usedBytes: (input.usedBytes as number | undefined) ?? Number(existing.usedBytes),
    freeBytes: input.freeBytes as number | undefined,
  });

  return prisma.storagePool.update({
    where: { id },
    data: {
      ...(input.name !== undefined ? { name: input.name as string } : {}),
      ...(input.poolType !== undefined ? { poolType: (input.poolType as string) ?? null } : {}),
      ...(input.healthStatus !== undefined
        ? { healthStatus: deriveStorageHealth(computed.usagePercent, computed.totalBytes, input.healthStatus as HealthStatus) }
        : { healthStatus: deriveStorageHealth(computed.usagePercent, computed.totalBytes, existing.healthStatus) }),
      totalBytes: computed.totalBytes,
      usedBytes: computed.usedBytes,
      freeBytes: computed.freeBytes,
      usagePercent: computed.usagePercent,
    },
    include: { _count: { select: { volumes: true } } },
  }).then(async (pool) => {
    await recordAudit({ action: "storage.pool_updated", entityType: "storagePool", entityId: id, changes: input, actor, req });
    return pool;
  });
}

export async function deletePool(id: string, actor: AuditActor, req: Request) {
  const existing = await prisma.storagePool.findUnique({ where: { id } });
  if (!existing) throw new NotFoundError("Storage pool");
  await prisma.storagePool.delete({ where: { id } });
  await recordAudit({ action: "storage.pool_deleted", entityType: "storagePool", entityId: id, changes: { name: existing.name }, actor, req });
}

// ---------------------------------------------------------------------------
// Volumes
// ---------------------------------------------------------------------------

export async function listVolumes(filters: { storageSystemId?: string; storagePoolId?: string; q?: string }) {
  return prisma.storageVolume.findMany({
    where: {
      ...(filters.storageSystemId ? { storageSystemId: filters.storageSystemId } : {}),
      ...(filters.storagePoolId ? { storagePoolId: filters.storagePoolId } : {}),
      ...(filters.q ? { name: contains(filters.q) } : {}),
      storageSystem: { deletedAt: null },
    },
    include: {
      storageSystem: { select: { id: true, name: true } },
      storagePool: { select: { id: true, name: true } },
      mappings: true,
    },
    orderBy: { name: "asc" },
  });
}

export async function createVolume(input: Record<string, unknown>, actor: AuditActor, req: Request) {
  const system = await prisma.storageSystem.findFirst({ where: { id: input.storageSystemId as string, deletedAt: null } });
  if (!system) throw new BadRequestError("The selected storage system does not exist");

  if (input.storagePoolId) {
    const pool = await prisma.storagePool.findFirst({ where: { id: input.storagePoolId as string, storageSystemId: system.id } });
    if (!pool) throw new BadRequestError("The selected storage pool does not belong to this storage system");
  }

  const volume = await prisma.storageVolume.create({
    data: {
      storageSystemId: system.id,
      storagePoolId: (input.storagePoolId as string | null) ?? null,
      name: input.name as string,
      volumeId: (input.volumeId as string) ?? null,
      externalId: (input.externalId as string) ?? null,
      capacityBytes: BigInt((input.capacityBytes as number | null) ?? 0),
      usedBytes: BigInt((input.usedBytes as number | null) ?? 0),
      lunId: (input.lunId as string) ?? null,
      provisioningType: (input.provisioningType as string) ?? null,
      hostMappingStatus: (input.hostMappingStatus as string) ?? null,
    },
    include: { mappings: true },
  });
  await recordAudit({ action: "storage.volume_created", entityType: "storageVolume", entityId: volume.id, changes: { name: volume.name }, actor, req });
  return volume;
}

export async function updateVolume(id: string, input: Record<string, unknown>, actor: AuditActor, req: Request) {
  const existing = await prisma.storageVolume.findUnique({ where: { id } });
  if (!existing) throw new NotFoundError("Storage volume");
  const volume = await prisma.storageVolume.update({
    where: { id },
    data: {
      ...(input.name !== undefined ? { name: input.name as string } : {}),
      ...(input.volumeId !== undefined ? { volumeId: (input.volumeId as string) ?? null } : {}),
      ...(input.storagePoolId !== undefined ? { storagePoolId: input.storagePoolId as string | null } : {}),
      ...(input.capacityBytes !== undefined ? { capacityBytes: BigInt((input.capacityBytes as number | null) ?? 0) } : {}),
      ...(input.usedBytes !== undefined ? { usedBytes: BigInt((input.usedBytes as number | null) ?? 0) } : {}),
      ...(input.lunId !== undefined ? { lunId: (input.lunId as string) ?? null } : {}),
      ...(input.provisioningType !== undefined ? { provisioningType: (input.provisioningType as string) ?? null } : {}),
      ...(input.hostMappingStatus !== undefined ? { hostMappingStatus: (input.hostMappingStatus as string) ?? null } : {}),
    },
    include: { mappings: true },
  });
  await recordAudit({ action: "storage.volume_updated", entityType: "storageVolume", entityId: id, changes: input, actor, req });
  return volume;
}

export async function deleteVolume(id: string, actor: AuditActor, req: Request) {
  const existing = await prisma.storageVolume.findUnique({ where: { id } });
  if (!existing) throw new NotFoundError("Storage volume");
  await prisma.storageVolume.delete({ where: { id } });
  await recordAudit({ action: "storage.volume_deleted", entityType: "storageVolume", entityId: id, changes: { name: existing.name }, actor, req });
}

export async function addHostMapping(input: Record<string, unknown>, actor: AuditActor, req: Request) {
  const volume = await prisma.storageVolume.findUnique({ where: { id: input.volumeId as string } });
  if (!volume) throw new BadRequestError("The selected volume does not exist");
  const mapping = await prisma.storageHostMapping.create({
    data: {
      volumeId: volume.id,
      hostName: input.hostName as string,
      hostId: (input.hostId as string) ?? null,
      protocol: (input.protocol as string) ?? null,
      lunId: (input.lunId as string) ?? null,
    },
  });
  await recordAudit({
    action: "storage.mapping_created",
    entityType: "storageVolume",
    entityId: volume.id,
    changes: { hostName: mapping.hostName },
    actor,
    req,
  });
  return mapping;
}

export async function removeHostMapping(id: string, actor: AuditActor, req: Request) {
  const mapping = await prisma.storageHostMapping.findUnique({ where: { id } });
  if (!mapping) throw new NotFoundError("Host mapping");
  await prisma.storageHostMapping.delete({ where: { id } });
  await recordAudit({
    action: "storage.mapping_removed",
    entityType: "storageVolume",
    entityId: mapping.volumeId,
    changes: { hostName: mapping.hostName },
    actor,
    req,
  });
}
