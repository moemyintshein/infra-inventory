import type { Integration, StorageAdapter } from "@prisma/client";
import { capacity } from "../../lib/asset-link";
import { deriveStorageHealth } from "../../lib/storage-health";
import type { Tx } from "../../lib/prisma";
import type { DiscoveredStorageSystem } from "./types";

function adapterFor(integration: Integration, requested?: StorageAdapter | null): StorageAdapter {
  if (requested) return requested;
  switch (integration.type) {
    case "storage_powerstore":
      return "powerstore";
    case "storage_unity":
      return "unity";
    case "storage_powerprotect":
      return "powerprotect";
    default:
      return "other";
  }
}

async function upsertStorageAsset(
  tx: Tx,
  integration: Integration,
  input: {
    assetTypeSlug: string;
    hostname: string;
    displayName: string;
    sourceRef: string;
    manufacturer: string;
    model?: string | null;
    diskBytes?: number | bigint | null;
    environmentId?: string | null;
    description?: string | null;
  },
): Promise<string> {
  const assetType = await tx.assetType.findUnique({ where: { slug: input.assetTypeSlug }, select: { id: true } });
  if (!assetType) throw new Error(`Asset type "${input.assetTypeSlug}" is not configured`);

  const existing = await tx.asset.findFirst({
    where: { discoveryIntegrationId: integration.id, sourceRef: input.sourceRef, deletedAt: null },
    select: { id: true },
  });
  const data = {
    hostname: input.hostname,
    displayName: input.displayName,
    assetTypeId: assetType.id,
    manufacturer: input.manufacturer,
    model: input.model ?? null,
    diskBytes: input.diskBytes !== undefined && input.diskBytes !== null ? BigInt(input.diskBytes) : null,
    environmentId: input.environmentId ?? null,
    description: input.description ?? null,
    source: "storage_api" as const,
    sourceRef: input.sourceRef,
    discoveryIntegrationId: integration.id,
    lastDiscoveredAt: new Date(),
    staleAt: null,
    status: "active" as const,
  };

  if (existing) {
    await tx.asset.update({ where: { id: existing.id }, data });
    return existing.id;
  }
  const created = await tx.asset.create({ data });
  return created.id;
}

async function ensureStorageRelationship(
  tx: Tx,
  sourceAssetId: string | null | undefined,
  targetAssetId: string | null | undefined,
  type: "managed_by" | "hosted_by",
): Promise<void> {
  if (!sourceAssetId || !targetAssetId || sourceAssetId === targetAssetId) return;
  await tx.assetRelationship.upsert({
    where: { sourceAssetId_targetAssetId_type: { sourceAssetId, targetAssetId, type } },
    create: { sourceAssetId, targetAssetId, type, verified: true, confidence: 100, source: "storage_api" },
    update: {},
  });
}

export async function applyStorage(
  tx: Tx,
  integration: Integration,
  storage: DiscoveredStorageSystem,
  assetId: string | null,
): Promise<void> {
  const now = new Date();
  const totals = capacity({
    totalBytes: storage.totalBytes ?? null,
    usedBytes: storage.usedBytes ?? null,
    freeBytes: storage.freeBytes ?? null,
  });

  const existing = assetId
    ? await tx.storageSystem.findUnique({ where: { assetId } })
    : await tx.storageSystem.findFirst({
        where: {
          deletedAt: null,
          OR: [
            { integrationId: integration.id, name: storage.name },
            ...(storage.serialNumber ? [{ serialNumber: storage.serialNumber }] : []),
            ...(storage.managementIp ? [{ managementIp: storage.managementIp }] : []),
          ],
        },
      });

  const data = {
    assetId,
    name: storage.name,
    vendor: storage.vendor,
    model: storage.model ?? null,
    serialNumber: storage.serialNumber ?? null,
    managementIp: storage.managementIp ?? null,
    firmwareVersion: storage.firmwareVersion ?? null,
    environmentId: await resolveEnvironmentId(tx, storage.environmentName),
    locationId: await resolveLocationId(tx, storage.locationCode),
    totalBytes: totals.totalBytes,
    usedBytes: totals.usedBytes,
    freeBytes: totals.freeBytes,
    usagePercent: totals.usagePercent,
    physicalTotalBytes: storage.physicalTotalBytes !== undefined && storage.physicalTotalBytes !== null ? BigInt(storage.physicalTotalBytes) : null,
    physicalUsedBytes: storage.physicalUsedBytes !== undefined && storage.physicalUsedBytes !== null ? BigInt(storage.physicalUsedBytes) : null,
    healthStatus: deriveStorageHealth(totals.usagePercent, totals.totalBytes, storage.healthStatus),
    adapter: adapterFor(integration, storage.adapter),
    integrationId: integration.id,
    lastSyncAt: now,
    description: storage.description ?? null,
    deletedAt: null,
  } as const;

  const system = existing
    ? await tx.storageSystem.update({ where: { id: existing.id }, data })
    : await tx.storageSystem.create({ data });

  await tx.capacitySnapshot.create({
    data: {
      entityType: "storage_system",
      entityId: system.id,
      totalBytes: totals.totalBytes,
      usedBytes: totals.usedBytes,
      freeBytes: totals.freeBytes,
      usagePercent: totals.usagePercent,
    },
  });

  const poolIdsByName = new Map<string, string>();
  const poolAssetIdsByName = new Map<string, string>();
  for (const pool of storage.pools ?? []) {
    const poolCapacity = capacity({
      totalBytes: pool.totalBytes ?? null,
      usedBytes: pool.usedBytes ?? null,
      freeBytes: pool.freeBytes ?? null,
    });
    const poolAssetId = await upsertStorageAsset(tx, integration, {
      assetTypeSlug: "storage_pool",
      hostname: `${system.name}/${pool.name}`,
      displayName: pool.name,
      sourceRef: `${system.name}:${pool.externalId ?? pool.name}`,
      manufacturer: system.vendor,
      model: pool.poolType ?? "Storage Pool",
      diskBytes: poolCapacity.totalBytes,
      environmentId: data.environmentId,
      description: `Storage pool on ${system.name}`,
    });
    const saved = await tx.storagePool.upsert({
      where: { storageSystemId_name: { storageSystemId: system.id, name: pool.name } },
      create: {
        storageSystemId: system.id,
        assetId: poolAssetId,
        name: pool.name,
        externalId: pool.externalId ?? null,
        poolType: pool.poolType ?? null,
        totalBytes: poolCapacity.totalBytes,
        usedBytes: poolCapacity.usedBytes,
        freeBytes: poolCapacity.freeBytes,
        usagePercent: poolCapacity.usagePercent,
        healthStatus: deriveStorageHealth(poolCapacity.usagePercent, poolCapacity.totalBytes, pool.healthStatus),
      },
      update: {
        assetId: poolAssetId,
        externalId: pool.externalId ?? null,
        poolType: pool.poolType ?? null,
        totalBytes: poolCapacity.totalBytes,
        usedBytes: poolCapacity.usedBytes,
        freeBytes: poolCapacity.freeBytes,
        usagePercent: poolCapacity.usagePercent,
        healthStatus: deriveStorageHealth(poolCapacity.usagePercent, poolCapacity.totalBytes, pool.healthStatus),
      },
    });
    poolIdsByName.set(pool.name, saved.id);
    poolAssetIdsByName.set(pool.name, poolAssetId);
    await ensureStorageRelationship(tx, poolAssetId, system.assetId, "managed_by");
    await tx.capacitySnapshot.create({
      data: {
        entityType: "storage_pool",
        entityId: saved.id,
        totalBytes: poolCapacity.totalBytes,
        usedBytes: poolCapacity.usedBytes,
        freeBytes: poolCapacity.freeBytes,
        usagePercent: poolCapacity.usagePercent,
      },
    });
  }

  for (const volume of storage.volumes ?? []) {
    const poolId = volume.poolName ? (poolIdsByName.get(volume.poolName) ?? null) : null;
    const poolAssetId = volume.poolName ? (poolAssetIdsByName.get(volume.poolName) ?? null) : null;
    const capacityBytes = BigInt(Math.max(0, Math.round(volume.capacityBytes ?? 0)));
    const volumeAssetId = await upsertStorageAsset(tx, integration, {
      assetTypeSlug: "storage_volume",
      hostname: `${system.name}/${volume.poolName ?? "unassigned"}/${volume.name}`,
      displayName: volume.name,
      sourceRef: `${system.name}:${volume.poolName ?? "unassigned"}:${volume.externalId ?? volume.name}`,
      manufacturer: system.vendor,
      model: volume.provisioningType ?? "Storage Volume",
      diskBytes: capacityBytes,
      environmentId: data.environmentId,
      description: `Storage volume on ${system.name}`,
    });
    const saved = await tx.storageVolume.upsert({
      where: { storageSystemId_name: { storageSystemId: system.id, name: volume.name } },
      create: {
        storageSystemId: system.id,
        storagePoolId: poolId,
        assetId: volumeAssetId,
        name: volume.name,
        externalId: volume.externalId ?? null,
        capacityBytes,
        usedBytes: BigInt(Math.max(0, Math.round(volume.usedBytes ?? 0))),
        lunId: volume.lunId ?? null,
        provisioningType: volume.provisioningType ?? null,
        hostMappingStatus: volume.hostMappingStatus ?? null,
      },
      update: {
        storagePoolId: poolId,
        assetId: volumeAssetId,
        externalId: volume.externalId ?? null,
        capacityBytes,
        usedBytes: BigInt(Math.max(0, Math.round(volume.usedBytes ?? 0))),
        lunId: volume.lunId ?? null,
        provisioningType: volume.provisioningType ?? null,
        hostMappingStatus: volume.hostMappingStatus ?? null,
      },
    });

    if (poolAssetId) {
      await ensureStorageRelationship(tx, volumeAssetId, poolAssetId, "hosted_by");
    } else {
      await ensureStorageRelationship(tx, volumeAssetId, system.assetId, "managed_by");
    }

    for (const mapping of volume.mappings ?? []) {
      await tx.storageHostMapping.upsert({
        where: { volumeId_hostName: { volumeId: saved.id, hostName: mapping.hostName } },
        create: {
          volumeId: saved.id,
          hostName: mapping.hostName,
          hostId: mapping.hostId ?? null,
          protocol: mapping.protocol ?? null,
          lunId: mapping.lunId ?? volume.lunId ?? null,
        },
        update: {
          hostId: mapping.hostId ?? null,
          protocol: mapping.protocol ?? null,
          lunId: mapping.lunId ?? volume.lunId ?? null,
        },
      });
    }
  }
}

async function resolveEnvironmentId(tx: Tx, name: string | null | undefined): Promise<string | null> {
  if (!name) return null;
  const environment = await tx.environment.findFirst({ where: { OR: [{ name }, { slug: name }] }, select: { id: true } });
  return environment?.id ?? null;
}

async function resolveLocationId(tx: Tx, code: string | null | undefined): Promise<string | null> {
  if (!code) return null;
  const location = await tx.location.findFirst({ where: { OR: [{ code }, { name: code }] }, select: { id: true } });
  return location?.id ?? null;
}
