import type { Request } from "express";
import { prisma } from "../../lib/prisma";
import { ConflictError, NotFoundError } from "../../lib/errors";
import { recordAudit, type AuditActor } from "../../lib/audit";

// ---------------------------------------------------------------------------
// Asset types
// ---------------------------------------------------------------------------

export async function listAssetTypes() {
  return prisma.assetType.findMany({
    include: { _count: { select: { assets: { where: { deletedAt: null } } } } },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
  });
}

export async function createAssetType(input: Record<string, unknown>, actor: AuditActor, req: Request) {
  const created = await prisma.assetType.create({
    data: {
      name: input.name as string,
      slug: (input.slug as string | undefined) ?? slugify(input.name as string),
      category: input.category as never,
      description: (input.description as string) ?? null,
      icon: (input.icon as string) ?? null,
      sortOrder: (input.sortOrder as number) ?? 0,
    },
  });
  await recordAudit({ action: "reference.asset_type_created", entityType: "assetType", entityId: created.id, changes: input, actor, req });
  return created;
}

export async function updateAssetType(id: string, input: Record<string, unknown>, actor: AuditActor, req: Request) {
  const existing = await prisma.assetType.findUnique({ where: { id } });
  if (!existing) throw new NotFoundError("Asset type");
  const updated = await prisma.assetType.update({
    where: { id },
    data: {
      name: input.name as string | undefined,
      slug: input.slug as string | undefined,
      category: input.category as never,
      description: input.description as string | undefined,
      icon: input.icon as string | undefined,
      sortOrder: input.sortOrder as number | undefined,
    },
  });
  await recordAudit({ action: "reference.asset_type_updated", entityType: "assetType", entityId: id, changes: input, actor, req });
  return updated;
}

export async function deleteAssetType(id: string, actor: AuditActor, req: Request) {
  const inUse = await prisma.asset.count({ where: { assetTypeId: id } });
  if (inUse > 0) throw new ConflictError("This asset type is assigned to assets and cannot be deleted");
  const existing = await prisma.assetType.findUnique({ where: { id } });
  if (!existing) throw new NotFoundError("Asset type");
  if (existing.isSystem) throw new ConflictError("System asset types cannot be deleted");
  await prisma.assetType.delete({ where: { id } });
  await recordAudit({ action: "reference.asset_type_deleted", entityType: "assetType", entityId: id, changes: existing, actor, req });
}

// ---------------------------------------------------------------------------
// Environments
// ---------------------------------------------------------------------------

export async function listEnvironments() {
  return prisma.environment.findMany({
    include: { _count: { select: { assets: { where: { deletedAt: null } } } } },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
  });
}

export async function createEnvironment(input: Record<string, unknown>, actor: AuditActor, req: Request) {
  const created = await prisma.environment.create({
    data: {
      name: input.name as string,
      slug: (input.slug as string | undefined) ?? slugify(input.name as string),
      description: (input.description as string) ?? null,
      color: (input.color as string) ?? "#64748b",
      sortOrder: (input.sortOrder as number) ?? 0,
    },
  });
  await recordAudit({ action: "reference.environment_created", entityType: "environment", entityId: created.id, changes: input, actor, req });
  return created;
}

export async function updateEnvironment(id: string, input: Record<string, unknown>, actor: AuditActor, req: Request) {
  const existing = await prisma.environment.findUnique({ where: { id } });
  if (!existing) throw new NotFoundError("Environment");
  const updated = await prisma.environment.update({
    where: { id },
    data: {
      name: input.name as string | undefined,
      slug: input.slug as string | undefined,
      description: input.description as string | undefined,
      color: input.color as string | undefined,
      sortOrder: input.sortOrder as number | undefined,
    },
  });
  await recordAudit({ action: "reference.environment_updated", entityType: "environment", entityId: id, changes: input, actor, req });
  return updated;
}

export async function deleteEnvironment(id: string, actor: AuditActor, req: Request) {
  const existing = await prisma.environment.findUnique({ where: { id } });
  if (!existing) throw new NotFoundError("Environment");
  if (existing.isSystem) throw new ConflictError("System environments cannot be deleted");
  const inUse = await prisma.asset.count({ where: { environmentId: id } });
  if (inUse > 0) throw new ConflictError("This environment is assigned to assets and cannot be deleted");
  await prisma.environment.delete({ where: { id } });
  await recordAudit({ action: "reference.environment_deleted", entityType: "environment", entityId: id, changes: existing, actor, req });
}

// ---------------------------------------------------------------------------
// Locations and racks
// ---------------------------------------------------------------------------

export async function listLocations() {
  return prisma.location.findMany({
    include: { _count: { select: { racks: true, assets: { where: { deletedAt: null } } } }, racks: { orderBy: { name: "asc" } } },
    orderBy: { name: "asc" },
  });
}

export async function createLocation(input: Record<string, unknown>, actor: AuditActor, req: Request) {
  const created = await prisma.location.create({
    data: {
      name: input.name as string,
      code: (input.code as string).toUpperCase(),
      siteType: (input.siteType as string) ?? null,
      address: (input.address as string) ?? null,
      city: (input.city as string) ?? null,
      country: (input.country as string) ?? null,
      notes: (input.notes as string) ?? null,
    },
  });
  await recordAudit({ action: "reference.location_created", entityType: "location", entityId: created.id, changes: input, actor, req });
  return created;
}

export async function updateLocation(id: string, input: Record<string, unknown>, actor: AuditActor, req: Request) {
  const existing = await prisma.location.findUnique({ where: { id } });
  if (!existing) throw new NotFoundError("Location");
  const updated = await prisma.location.update({
    where: { id },
    data: {
      name: input.name as string | undefined,
      code: input.code ? (input.code as string).toUpperCase() : undefined,
      siteType: input.siteType as string | undefined,
      address: input.address as string | undefined,
      city: input.city as string | undefined,
      country: input.country as string | undefined,
      notes: input.notes as string | undefined,
    },
  });
  await recordAudit({ action: "reference.location_updated", entityType: "location", entityId: id, changes: input, actor, req });
  return updated;
}

export async function deleteLocation(id: string, actor: AuditActor, req: Request) {
  const existing = await prisma.location.findUnique({ where: { id } });
  if (!existing) throw new NotFoundError("Location");
  const inUse = await prisma.asset.count({ where: { locationId: id } });
  if (inUse > 0) throw new ConflictError("This location is assigned to assets and cannot be deleted");
  await prisma.location.delete({ where: { id } });
  await recordAudit({ action: "reference.location_deleted", entityType: "location", entityId: id, changes: existing, actor, req });
}

export async function createRack(input: Record<string, unknown>, actor: AuditActor, req: Request) {
  const location = await prisma.location.findUnique({ where: { id: input.locationId as string } });
  if (!location) throw new NotFoundError("Location");
  const created = await prisma.rack.create({
    data: {
      locationId: input.locationId as string,
      name: input.name as string,
      row: (input.row as string) ?? null,
      position: (input.position as string) ?? null,
      totalUnits: (input.totalUnits as number) ?? null,
      description: (input.description as string) ?? null,
    },
  });
  await recordAudit({ action: "reference.rack_created", entityType: "rack", entityId: created.id, changes: input, actor, req });
  return created;
}

export async function updateRack(id: string, input: Record<string, unknown>, actor: AuditActor, req: Request) {
  const existing = await prisma.rack.findUnique({ where: { id } });
  if (!existing) throw new NotFoundError("Rack");
  const updated = await prisma.rack.update({
    where: { id },
    data: {
      name: input.name as string | undefined,
      row: input.row as string | undefined,
      position: input.position as string | undefined,
      totalUnits: input.totalUnits as number | undefined,
      description: input.description as string | undefined,
    },
  });
  await recordAudit({ action: "reference.rack_updated", entityType: "rack", entityId: id, changes: input, actor, req });
  return updated;
}

export async function deleteRack(id: string, actor: AuditActor, req: Request) {
  const existing = await prisma.rack.findUnique({ where: { id } });
  if (!existing) throw new NotFoundError("Rack");
  const inUse = await prisma.asset.count({ where: { rackId: id } });
  if (inUse > 0) throw new ConflictError("This rack contains assets and cannot be deleted");
  await prisma.rack.delete({ where: { id } });
  await recordAudit({ action: "reference.rack_deleted", entityType: "rack", entityId: id, changes: existing, actor, req });
}

// ---------------------------------------------------------------------------
// Operating systems
// ---------------------------------------------------------------------------

export async function listOperatingSystems() {
  return prisma.operatingSystem.findMany({
    include: { _count: { select: { assets: { where: { deletedAt: null } } } } },
    orderBy: [{ family: "asc" }, { name: "asc" }, { version: "desc" }],
  });
}

export async function createOperatingSystem(input: Record<string, unknown>, actor: AuditActor, req: Request) {
  const created = await prisma.operatingSystem.create({
    data: {
      name: input.name as string,
      version: input.version as string,
      family: (input.family as string) ?? "linux",
      vendor: (input.vendor as string) ?? null,
      eolDate: (input.eolDate as Date) ?? null,
    },
  });
  await recordAudit({ action: "reference.os_created", entityType: "operatingSystem", entityId: created.id, changes: input, actor, req });
  return created;
}

export async function updateOperatingSystem(id: string, input: Record<string, unknown>, actor: AuditActor, req: Request) {
  const existing = await prisma.operatingSystem.findUnique({ where: { id } });
  if (!existing) throw new NotFoundError("Operating system");
  const updated = await prisma.operatingSystem.update({
    where: { id },
    data: {
      name: input.name as string | undefined,
      version: input.version as string | undefined,
      family: input.family as string | undefined,
      vendor: input.vendor as string | undefined,
      eolDate: input.eolDate as Date | undefined,
    },
  });
  await recordAudit({ action: "reference.os_updated", entityType: "operatingSystem", entityId: id, changes: input, actor, req });
  return updated;
}

export async function deleteOperatingSystem(id: string, actor: AuditActor, req: Request) {
  const existing = await prisma.operatingSystem.findUnique({ where: { id } });
  if (!existing) throw new NotFoundError("Operating system");
  const inUse = await prisma.asset.count({ where: { operatingSystemId: id } });
  if (inUse > 0) throw new ConflictError("This operating system is assigned to assets and cannot be deleted");
  await prisma.operatingSystem.delete({ where: { id } });
  await recordAudit({ action: "reference.os_deleted", entityType: "operatingSystem", entityId: id, changes: existing, actor, req });
}

function slugify(raw: string): string {
  return raw
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 60);
}
