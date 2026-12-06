import type { Prisma } from "@prisma/client";
import type { Request } from "express";
import { prisma } from "../../lib/prisma";
import { BadRequestError, ConflictError, NotFoundError } from "../../lib/errors";
import { recordAudit, diffFields, type AuditActor } from "../../lib/audit";
import { getSettings } from "../../lib/settings";
import { markManualFields } from "../discovery/provenance";
import {
  findAssetById,
  findAssetDetail,
  type AssetListFilters,
  listAssets,
  lookupAssets,
} from "./assets.repository";
import type { AssetCreateInput, AssetUpdateInput } from "@infravault/shared";
import { buildMeta } from "@infravault/shared";

// Re-export list helpers for the route layer.
export { listAssets, lookupAssets, findAssetDetail, findAssetById };

export interface DuplicateCriteria {
  assetTag?: string | null;
  serialNumber?: string | null;
  hostname?: string | null;
  environmentId?: string | null;
}

/**
 * Detects duplicate assets using the administrator-configured identifier
 * strategy. Archived (but not deleted) assets still count as duplicates so
 * identifiers cannot silently collide.
 */
export async function findDuplicateAsset(criteria: DuplicateCriteria, excludeId?: string) {
  const settings = await getSettings();
  const or: Prisma.AssetWhereInput[] = [];

  if ((settings.assetUniqueness === "assetTag" || settings.assetUniqueness === "assetTagOrSerial") && criteria.assetTag) {
    or.push({ assetTag: criteria.assetTag });
  }
  if (
    (settings.assetUniqueness === "serialNumber" || settings.assetUniqueness === "assetTagOrSerial") &&
    criteria.serialNumber
  ) {
    or.push({ serialNumber: criteria.serialNumber });
  }
  if (settings.assetUniqueness === "hostname" && criteria.hostname) {
    or.push({
      hostname: { equals: criteria.hostname, mode: "insensitive" },
      environmentId: criteria.environmentId ?? null,
    });
  }

  // Always guard against an exact hostname + environment duplicate when no
  // identifier was supplied, which is the most common manual data-entry error.
  if (or.length === 0 && criteria.hostname) {
    or.push({
      hostname: { equals: criteria.hostname, mode: "insensitive" },
      environmentId: criteria.environmentId ?? null,
    });
  }

  if (or.length === 0) return null;

  return prisma.asset.findFirst({
    where: {
      deletedAt: null,
      ...(excludeId ? { id: { not: excludeId } } : {}),
      OR: or,
    },
    select: {
      id: true,
      hostname: true,
      assetTag: true,
      serialNumber: true,
      status: true,
      deletedAt: true,
      assetType: { select: { name: true } },
    },
  });
}

async function assertAssetType(assetTypeId: string): Promise<void> {
  const exists = await prisma.assetType.findUnique({ where: { id: assetTypeId }, select: { id: true } });
  if (!exists) throw new BadRequestError("The selected asset type does not exist");
}

const AUDITED_FIELDS = [
  "assetTag",
  "hostname",
  "displayName",
  "assetTypeId",
  "manufacturer",
  "model",
  "serialNumber",
  "managementIp",
  "primaryIp",
  "operatingSystemId",
  "osVersion",
  "cpuModel",
  "cpuCores",
  "memoryMb",
  "diskBytes",
  "environmentId",
  "locationId",
  "datacenter",
  "rackId",
  "rackUnit",
  "ownerName",
  "ownerEmail",
  "ownerPhone",
  "businessApplication",
  "purchaseDate",
  "purchasePrice",
  "currency",
  "purchaseOrder",
  "vendor",
  "costCenter",
  "warrantyStart",
  "warrantyEnd",
  "supportContract",
  "supportExpiry",
  "licenseType",
  "licenseExpiry",
  "endOfLife",
  "description",
  "status",
  "source",
];

function scalarData(input: AssetCreateInput): Prisma.AssetUncheckedCreateInput {
  return {
    assetTag: input.assetTag ?? null,
    hostname: input.hostname,
    displayName: input.displayName ?? null,
    assetTypeId: input.assetTypeId,
    manufacturer: input.manufacturer ?? null,
    model: input.model ?? null,
    serialNumber: input.serialNumber ?? null,
    managementIp: input.managementIp ?? null,
    primaryIp: input.primaryIp ?? null,
    operatingSystemId: input.operatingSystemId ?? null,
    osVersion: input.osVersion ?? null,
    cpuModel: input.cpuModel ?? null,
    cpuCores: input.cpuCores ?? null,
    memoryMb: input.memoryMb ?? null,
    diskBytes: input.diskBytes !== undefined && input.diskBytes !== null ? BigInt(input.diskBytes) : null,
    environmentId: input.environmentId ?? null,
    locationId: input.locationId ?? null,
    datacenter: input.datacenter ?? null,
    rackId: input.rackId ?? null,
    rackUnit: input.rackUnit ?? null,
    ownerName: input.ownerName ?? null,
    ownerEmail: input.ownerEmail ?? null,
    ownerPhone: input.ownerPhone ?? null,
    businessApplication: input.businessApplication ?? null,
    assetCode: input.assetCode ?? null,
    assetCategory: input.assetCategory ?? null,
    purchaseDate: input.purchaseDate ?? null,
    purchasePrice: input.purchasePrice ?? null,
    currency: input.currency?.toUpperCase() ?? null,
    purchaseOrder: input.purchaseOrder ?? null,
    vendor: input.vendor ?? null,
    costCenter: input.costCenter ?? null,
    warrantyStart: input.warrantyStart ?? null,
    warrantyEnd: input.warrantyEnd ?? null,
    supportContract: input.supportContract ?? null,
    supportExpiry: input.supportExpiry ?? null,
    licenseType: input.licenseType ?? null,
    licenseExpiry: input.licenseExpiry ?? null,
    endOfLife: input.endOfLife ?? null,
    description: input.description ?? null,
    status: input.status ?? "active",
    source: input.source ?? "manual",
    lastDiscoveredAt: input.lastDiscoveredAt ?? null,
  };
}

export async function createAsset(input: AssetCreateInput, actor: AuditActor, req: Request) {
  await assertAssetType(input.assetTypeId);

  const duplicate = await findDuplicateAsset({
    assetTag: input.assetTag,
    serialNumber: input.serialNumber,
    hostname: input.hostname,
    environmentId: input.environmentId,
  });
  if (duplicate) {
    throw new ConflictError(
      `An asset with the same identifier already exists (${duplicate.hostname}${duplicate.assetTag ? `, tag ${duplicate.assetTag}` : ""}${duplicate.serialNumber ? `, serial ${duplicate.serialNumber}` : ""}). Restore the existing record or use a different identifier.`,
      { existingAssetId: duplicate.id, existingStatus: duplicate.status },
    );
  }

  const created = await prisma.$transaction(async (tx) => {
    const asset = await tx.asset.create({
      data: {
        ...scalarData(input),
        createdById: actor.id,
        updatedById: actor.id,
        ...(input.serverDetail
          ? {
              serverDetail: {
                create: {
                  formFactor: input.serverDetail.formFactor ?? null,
                  cpuSockets: input.serverDetail.cpuSockets ?? null,
                  cpuThreads: input.serverDetail.cpuThreads ?? null,
                  raidController: input.serverDetail.raidController ?? null,
                  biosVersion: input.serverDetail.biosVersion ?? null,
                  iloType: input.serverDetail.iloType ?? null,
                  iloIp: input.serverDetail.iloIp ?? null,
                  powerState: input.serverDetail.powerState ?? null,
                  cpuCores: input.cpuCores ?? null,
                  memoryMb: input.memoryMb ?? null,
                  diskBytes: input.diskBytes !== undefined && input.diskBytes !== null ? BigInt(input.diskBytes) : null,
                },
              },
            }
          : {}),
      },
      include: { assetType: true, environment: true, location: true },
    });
    await recordAudit({
      action: "asset.created",
      entityType: "asset",
      entityId: asset.id,
      changes: { hostname: asset.hostname, assetTag: asset.assetTag, assetTypeId: asset.assetTypeId },
      actor,
      req,
      tx,
    });
    return asset;
  });

  return created;
}

export async function updateAsset(id: string, input: AssetUpdateInput, actor: AuditActor, req: Request) {
  const existing = await prisma.asset.findFirst({ where: { id, deletedAt: null } });
  if (!existing) throw new NotFoundError("Asset");

  if (input.assetTypeId) await assertAssetType(input.assetTypeId);

  const touchesIdentity =
    input.assetTag !== undefined || input.serialNumber !== undefined || input.hostname !== undefined || input.environmentId !== undefined;

  if (touchesIdentity) {
    const duplicate = await findDuplicateAsset(
      {
        assetTag: input.assetTag ?? existing.assetTag,
        serialNumber: input.serialNumber ?? existing.serialNumber,
        hostname: input.hostname ?? existing.hostname,
        environmentId: input.environmentId !== undefined ? input.environmentId : existing.environmentId,
      },
      id,
    );
    if (duplicate) {
      throw new ConflictError("Another asset already uses one of these identifiers", { existingAssetId: duplicate.id });
    }
  }

  const data: Prisma.AssetUncheckedUpdateInput = {
    ...(input.assetTag !== undefined ? { assetTag: input.assetTag ?? null } : {}),
    ...(input.hostname !== undefined ? { hostname: input.hostname } : {}),
    ...(input.displayName !== undefined ? { displayName: input.displayName ?? null } : {}),
    ...(input.assetTypeId !== undefined ? { assetTypeId: input.assetTypeId } : {}),
    ...(input.manufacturer !== undefined ? { manufacturer: input.manufacturer ?? null } : {}),
    ...(input.model !== undefined ? { model: input.model ?? null } : {}),
    ...(input.serialNumber !== undefined ? { serialNumber: input.serialNumber ?? null } : {}),
    ...(input.managementIp !== undefined ? { managementIp: input.managementIp ?? null } : {}),
    ...(input.primaryIp !== undefined ? { primaryIp: input.primaryIp ?? null } : {}),
    ...(input.operatingSystemId !== undefined ? { operatingSystemId: input.operatingSystemId } : {}),
    ...(input.osVersion !== undefined ? { osVersion: input.osVersion ?? null } : {}),
    ...(input.cpuModel !== undefined ? { cpuModel: input.cpuModel ?? null } : {}),
    ...(input.cpuCores !== undefined ? { cpuCores: input.cpuCores ?? null } : {}),
    ...(input.memoryMb !== undefined ? { memoryMb: input.memoryMb ?? null } : {}),
    ...(input.diskBytes !== undefined ? { diskBytes: input.diskBytes !== null ? BigInt(input.diskBytes) : null } : {}),
    ...(input.environmentId !== undefined ? { environmentId: input.environmentId } : {}),
    ...(input.locationId !== undefined ? { locationId: input.locationId } : {}),
    ...(input.datacenter !== undefined ? { datacenter: input.datacenter ?? null } : {}),
    ...(input.rackId !== undefined ? { rackId: input.rackId } : {}),
    ...(input.rackUnit !== undefined ? { rackUnit: input.rackUnit ?? null } : {}),
    ...(input.ownerName !== undefined ? { ownerName: input.ownerName ?? null } : {}),
    ...(input.ownerEmail !== undefined ? { ownerEmail: input.ownerEmail ?? null } : {}),
    ...(input.ownerPhone !== undefined ? { ownerPhone: input.ownerPhone ?? null } : {}),
    ...(input.businessApplication !== undefined ? { businessApplication: input.businessApplication ?? null } : {}),
    ...(input.assetCode !== undefined ? { assetCode: input.assetCode ?? null } : {}),
    ...(input.assetCategory !== undefined ? { assetCategory: input.assetCategory ?? null } : {}),
    ...(input.purchaseDate !== undefined ? { purchaseDate: input.purchaseDate ?? null } : {}),
    ...(input.purchasePrice !== undefined ? { purchasePrice: input.purchasePrice ?? null } : {}),
    ...(input.currency !== undefined ? { currency: input.currency?.toUpperCase() ?? null } : {}),
    ...(input.purchaseOrder !== undefined ? { purchaseOrder: input.purchaseOrder ?? null } : {}),
    ...(input.vendor !== undefined ? { vendor: input.vendor ?? null } : {}),
    ...(input.costCenter !== undefined ? { costCenter: input.costCenter ?? null } : {}),
    ...(input.warrantyStart !== undefined ? { warrantyStart: input.warrantyStart ?? null } : {}),
    ...(input.warrantyEnd !== undefined ? { warrantyEnd: input.warrantyEnd ?? null } : {}),
    ...(input.supportContract !== undefined ? { supportContract: input.supportContract ?? null } : {}),
    ...(input.supportExpiry !== undefined ? { supportExpiry: input.supportExpiry ?? null } : {}),
    ...(input.licenseType !== undefined ? { licenseType: input.licenseType ?? null } : {}),
    ...(input.licenseExpiry !== undefined ? { licenseExpiry: input.licenseExpiry ?? null } : {}),
    ...(input.endOfLife !== undefined ? { endOfLife: input.endOfLife ?? null } : {}),
    ...(input.description !== undefined ? { description: input.description ?? null } : {}),
    ...(input.status !== undefined ? { status: input.status } : {}),
    ...(input.lastDiscoveredAt !== undefined ? { lastDiscoveredAt: input.lastDiscoveredAt ?? null } : {}),
    ...(input.status === "active" ? { archivedAt: null } : {}),
    updatedById: actor.id,
  };

  const updated = await prisma.$transaction(async (tx) => {
    const asset = await tx.asset.update({ where: { id }, data });

    if (input.serverDetail) {
      const detail = input.serverDetail;
      await tx.serverDetail.upsert({
        where: { assetId: id },
        create: {
          assetId: id,
          formFactor: detail.formFactor ?? null,
          cpuSockets: detail.cpuSockets ?? null,
          cpuThreads: detail.cpuThreads ?? null,
          raidController: detail.raidController ?? null,
          biosVersion: detail.biosVersion ?? null,
          iloType: detail.iloType ?? null,
          iloIp: detail.iloIp ?? null,
          powerState: detail.powerState ?? null,
          cpuCores: input.cpuCores ?? null,
          memoryMb: input.memoryMb ?? null,
          diskBytes: input.diskBytes !== undefined && input.diskBytes !== null ? BigInt(input.diskBytes) : null,
        },
        update: {
          ...(detail.formFactor !== undefined ? { formFactor: detail.formFactor } : {}),
          ...(detail.cpuSockets !== undefined ? { cpuSockets: detail.cpuSockets } : {}),
          ...(detail.cpuThreads !== undefined ? { cpuThreads: detail.cpuThreads } : {}),
          ...(detail.raidController !== undefined ? { raidController: detail.raidController } : {}),
          ...(detail.biosVersion !== undefined ? { biosVersion: detail.biosVersion } : {}),
          ...(detail.iloType !== undefined ? { iloType: detail.iloType } : {}),
          ...(detail.iloIp !== undefined ? { iloIp: detail.iloIp } : {}),
          ...(detail.powerState !== undefined ? { powerState: detail.powerState } : {}),
        },
      });
    }

    const changes = diffFields(
      existing as unknown as Record<string, unknown>,
      { ...existing, ...data } as unknown as Record<string, unknown>,
      AUDITED_FIELDS,
    );
    if (Object.keys(changes).length > 0) {
      await recordAudit({
        action: "asset.updated",
        entityType: "asset",
        entityId: id,
        changes,
        actor,
        req,
        tx,
      });
    }

    await markManualFields("asset", id, Object.keys(input), tx);
    return asset;
  });

  return updated;
}

export async function archiveAsset(id: string, reason: string | undefined, actor: AuditActor, req: Request) {
  const existing = await prisma.asset.findFirst({ where: { id, deletedAt: null } });
  if (!existing) throw new NotFoundError("Asset");
  if (existing.status === "archived") return existing;

  const archived = await prisma.asset.update({
    where: { id },
    data: { status: "archived", archivedAt: new Date(), updatedById: actor.id },
  });
  await recordAudit({
    action: "asset.archived",
    entityType: "asset",
    entityId: id,
    changes: { reason: reason ?? null, previousStatus: existing.status },
    actor,
    req,
  });
  return archived;
}

export async function restoreAsset(id: string, actor: AuditActor, req: Request) {
  const existing = await prisma.asset.findFirst({ where: { id, deletedAt: null } });
  if (!existing) throw new NotFoundError("Asset");
  if (existing.status !== "archived") return existing;

  const restored = await prisma.asset.update({
    where: { id },
    data: { status: "active", archivedAt: null, updatedById: actor.id },
  });
  await recordAudit({ action: "asset.restored", entityType: "asset", entityId: id, actor, req });
  return restored;
}

export async function deleteAsset(id: string, actor: AuditActor, req: Request) {
  const existing = await prisma.asset.findFirst({ where: { id, deletedAt: null } });
  if (!existing) throw new NotFoundError("Asset");

  await prisma.$transaction(async (tx) => {
    await tx.asset.update({
      where: { id },
      data: { deletedAt: new Date(), status: "archived", archivedAt: existing.archivedAt ?? new Date(), updatedById: actor.id },
    });
    // Asset-backed module records must not outlive their asset, otherwise the
    // storage/network lists keep showing a record whose asset is gone.
    await tx.storageSystem.updateMany({
      where: { assetId: id, deletedAt: null },
      data: { deletedAt: new Date() },
    });
    await tx.networkDevice.updateMany({
      where: { assetId: id, deletedAt: null },
      data: { deletedAt: new Date() },
    });
    await recordAudit({
      action: "asset.deleted",
      entityType: "asset",
      entityId: id,
      changes: { hostname: existing.hostname, assetTag: existing.assetTag },
      actor,
      req,
      tx,
    });
  });
}

export async function bulkUpdateAssets(
  input: {
    ids: string[];
    action:
      | "archive"
      | "restore"
      | "delete"
      | "setStatus"
      | "setEnvironment"
      | "setLocation"
      | "setOwner"
      | "clearOwner"
      | "addTags"
      | "removeTags";
    value?: string;
    tagIds?: string[];
  },
  actor: AuditActor,
  req: Request,
): Promise<{ affected: number }> {
  const where = { id: { in: input.ids }, deletedAt: null };

  if (input.action === "addTags" || input.action === "removeTags") {
    const tagIds = [...new Set(input.tagIds ?? [])];
    if (tagIds.length === 0) throw new BadRequestError("Select at least one tag");
    const tags = await prisma.tag.findMany({ where: { id: { in: tagIds } }, select: { id: true } });
    if (tags.length !== tagIds.length) throw new BadRequestError("One or more tags no longer exist");

    const affected = await prisma.$transaction(async (tx) => {
      const assets = await tx.asset.findMany({ where, select: { id: true } });
      const assetIds = assets.map((asset) => asset.id);
      if (assetIds.length === 0) return 0;

      if (input.action === "addTags") {
        await tx.tagAssignment.createMany({
          data: assetIds.flatMap((entityId) =>
            tagIds.map((tagId) => ({ tagId, entityType: "asset" as const, entityId, assignedById: actor.id })),
          ),
          skipDuplicates: true,
        });
      } else {
        await tx.tagAssignment.deleteMany({
          where: { entityType: "asset", entityId: { in: assetIds }, tagId: { in: tagIds } },
        });
      }
      await recordAudit({
        action: `asset.bulk_${input.action}`,
        entityType: "asset",
        entityId: null,
        changes: { count: assetIds.length, ids: assetIds, tagIds },
        actor,
        req,
        tx,
      });
      return assetIds.length;
    });
    return { affected };
  }

  if (input.action === "delete") {
    const affected = await prisma.$transaction(async (tx) => {
      const result = await tx.asset.updateMany({
        where,
        data: { deletedAt: new Date(), status: "archived", archivedAt: new Date(), updatedById: actor.id },
      });
      await tx.storageSystem.updateMany({
        where: { assetId: { in: input.ids }, deletedAt: null },
        data: { deletedAt: new Date() },
      });
      await tx.networkDevice.updateMany({
        where: { assetId: { in: input.ids }, deletedAt: null },
        data: { deletedAt: new Date() },
      });
      await recordAudit({
        action: "asset.bulk_deleted",
        entityType: "asset",
        entityId: null,
        changes: { count: result.count, ids: input.ids },
        actor,
        req,
        tx,
      });
      return result.count;
    });
    return { affected };
  }

  let data: Prisma.AssetUncheckedUpdateManyInput = { updatedById: actor.id };
  switch (input.action) {
    case "archive":
      data = { ...data, status: "archived", archivedAt: new Date() };
      break;
    case "restore":
      data = { ...data, status: "active", archivedAt: null };
      break;
    case "setStatus":
      if (!input.value) throw new BadRequestError("A status value is required");
      data = { ...data, status: input.value as never, ...(input.value === "active" ? { archivedAt: null } : {}) };
      break;
    case "setEnvironment":
      if (!input.value) throw new BadRequestError("An environment is required");
      data = { ...data, environmentId: input.value };
      break;
    case "setLocation":
      if (!input.value) throw new BadRequestError("A location is required");
      data = { ...data, locationId: input.value };
      break;
    case "setOwner":
      if (!input.value?.trim()) throw new BadRequestError("An owner name is required");
      data = { ...data, ownerName: input.value.trim() };
      break;
    case "clearOwner":
      data = { ...data, ownerName: null, ownerEmail: null, ownerPhone: null };
      break;
  }

  const result = await prisma.asset.updateMany({ where, data });
  await recordAudit({
    action: `asset.bulk_${input.action}`,
    entityType: "asset",
    entityId: null,
    changes: { count: result.count, ids: input.ids, value: input.value ?? null },
    actor,
    req,
  });
  return { affected: result.count };
}

export async function getAssetOrThrow(id: string, includeDeleted = false) {
  const asset = await findAssetDetail(id, includeDeleted);
  if (!asset) throw new NotFoundError("Asset");
  return asset;
}

export async function listAssetAudit(assetId: string, page: number, pageSize: number) {
  const where = { entityType: "asset", entityId: assetId };
  const [total, items] = await prisma.$transaction([
    prisma.auditLog.count({ where }),
    prisma.auditLog.findMany({ where, orderBy: { createdAt: "desc" }, skip: (page - 1) * pageSize, take: pageSize }),
  ]);
  return { items, meta: buildMeta(total, page, pageSize) };
}

export type { AssetListFilters };
