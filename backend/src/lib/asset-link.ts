import { prisma, type Tx } from "./prisma";
import { BadRequestError } from "./errors";

/**
 * Storage systems and network devices are first-class inventory assets. When a
 * record is created from its dedicated module without an existing asset link,
 * a matching Asset row is created automatically so it appears in global search,
 * dashboards, relationships and reports.
 */
export async function resolveAssetTypeId(slug: string): Promise<string> {
  const type = await prisma.assetType.findUnique({ where: { slug }, select: { id: true } });
  if (!type) {
    throw new BadRequestError(`Asset type "${slug}" is not configured. Run the database seed to install reference data.`);
  }
  return type.id;
}

export function hostnameFromName(name: string, prefix: string): string {
  const slug = name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9.-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 200);
  return slug.length > 0 ? slug : `${prefix}-${Date.now()}`;
}

export async function createAssetForModule(input: {
  assetTypeSlug: string;
  hostname: string;
  displayName: string;
  manufacturer?: string | null;
  model?: string | null;
  serialNumber?: string | null;
  managementIp?: string | null;
  environmentId?: string | null;
  locationId?: string | null;
  ownerName?: string | null;
  ownerEmail?: string | null;
  description?: string | null;
  assetCode?: string | null;
  assetCategory?: string | null;
}, db: Tx | typeof prisma = prisma): Promise<string> {
  const assetTypeId = await resolveAssetTypeId(input.assetTypeSlug);
  const asset = await db.asset.create({
    data: {
      hostname: input.hostname,
      displayName: input.displayName,
      assetTypeId,
      manufacturer: input.manufacturer ?? null,
      model: input.model ?? null,
      serialNumber: input.serialNumber ?? null,
      managementIp: input.managementIp ?? null,
      primaryIp: input.managementIp ?? null,
      environmentId: input.environmentId ?? null,
      locationId: input.locationId ?? null,
      ownerName: input.ownerName ?? null,
      ownerEmail: input.ownerEmail ?? null,
      description: input.description ?? null,
      assetCode: input.assetCode ?? null,
      assetCategory: input.assetCategory ?? null,
      status: "active",
      source: "manual",
    },
    select: { id: true },
  });
  return asset.id;
}

export function capacity(input: {
  totalBytes?: number | null;
  usedBytes?: number | null;
  freeBytes?: number | null;
  usagePercent?: number | null;
}): { totalBytes: bigint; usedBytes: bigint; freeBytes: bigint; usagePercent: number } {
  const total = BigInt(input.totalBytes ?? 0);
  const used = BigInt(input.usedBytes ?? 0);
  const free = input.freeBytes !== undefined && input.freeBytes !== null ? BigInt(input.freeBytes) : total > used ? total - used : 0n;
  const usagePercent =
    total > 0n ? Math.round((Number(used) / Number(total)) * 10_000) / 100 : Math.min(100, Math.max(0, input.usagePercent ?? 0));
  return { totalBytes: total, usedBytes: used, freeBytes: free, usagePercent };
}
