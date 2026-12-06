import type { Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { buildMeta } from "@infravault/shared";
import { getSettings } from "../../lib/settings";

export const DATA_QUALITY_ISSUES = [
  { key: "missing_owner", label: "Missing owner", description: "Active assets without an owner name or email.", severity: "warning" },
  { key: "missing_serial", label: "Missing serial number", description: "Assets without a serial number, which weakens discovery matching.", severity: "warning" },
  { key: "missing_asset_tag", label: "Missing asset tag", description: "Assets without an organisation asset tag.", severity: "info" },
  { key: "missing_location", label: "Missing location", description: "Assets without a recorded site or rack location.", severity: "info" },
  { key: "missing_commercial", label: "Missing commercial data", description: "Assets without a purchase date or purchase price.", severity: "info" },
  { key: "missing_environment", label: "Missing environment", description: "Assets that are not assigned to production, staging, DR or another environment.", severity: "warning" },
  { key: "warranty_expired", label: "Warranty expired", description: "Assets whose warranty end date has passed.", severity: "critical" },
  { key: "warranty_expiring", label: "Warranty expiring", description: "Warranties ending in the next 90 days.", severity: "warning" },
  { key: "support_expired", label: "Support expired", description: "Assets whose support contract has expired.", severity: "critical" },
  { key: "support_expiring", label: "Support expiring", description: "Support contracts ending in the next 90 days.", severity: "warning" },
  { key: "license_expired", label: "Licence expired", description: "Assets with an expired software licence.", severity: "critical" },
  { key: "license_expiring", label: "Licence expiring", description: "Licences ending in the next 90 days.", severity: "warning" },
  { key: "end_of_life", label: "End of life reached", description: "Assets that have reached their recorded end-of-life date.", severity: "warning" },
  { key: "stale_discovery", label: "Stale discovery", description: "Discovered assets that have not been seen recently.", severity: "warning" },
] as const;

export type DataQualityIssueKey = (typeof DATA_QUALITY_ISSUES)[number]["key"];

const BASE: Prisma.AssetWhereInput = { deletedAt: null, status: { not: "archived" } };
const DAY = 86_400_000;

function expiry(daysFromNow: number) {
  return new Date(Date.now() + daysFromNow * DAY);
}

function issueWhere(key: DataQualityIssueKey, staleDays: number): Prisma.AssetWhereInput {
  const now = new Date();
  switch (key) {
    case "missing_owner":
      return {
        AND: [
          { OR: [{ ownerName: null }, { ownerName: "" }] },
          { OR: [{ ownerEmail: null }, { ownerEmail: "" }] },
        ],
      };
    case "missing_serial":
      return { OR: [{ serialNumber: null }, { serialNumber: "" }] };
    case "missing_asset_tag":
      return { OR: [{ assetTag: null }, { assetTag: "" }] };
    case "missing_location":
      return { locationId: null };
    case "missing_commercial":
      return { purchaseDate: null, purchasePrice: null };
    case "missing_environment":
      return { environmentId: null };
    case "warranty_expired":
      return { warrantyEnd: { lt: now } };
    case "warranty_expiring":
      return { warrantyEnd: { gte: now, lte: expiry(90) } };
    case "support_expired":
      return { supportExpiry: { lt: now } };
    case "support_expiring":
      return { supportExpiry: { gte: now, lte: expiry(90) } };
    case "license_expired":
      return { licenseExpiry: { lt: now } };
    case "license_expiring":
      return { licenseExpiry: { gte: now, lte: expiry(90) } };
    case "end_of_life":
      return { endOfLife: { lte: now } };
    case "stale_discovery":
      return {
        source: { not: "manual" },
        OR: [{ lastDiscoveredAt: null }, { lastDiscoveredAt: { lt: new Date(Date.now() - staleDays * DAY) } }],
      };
  }
}

interface DuplicateAssetRow {
  id: string;
  hostname: string;
  assetTag: string | null;
  serialNumber: string | null;
  status: string;
  ownerName: string | null;
  assetType?: { name: string } | null;
}

async function groupDuplicates() {
  const assets = await prisma.asset.findMany({
    where: BASE,
    select: {
      id: true,
      hostname: true,
      assetTag: true,
      serialNumber: true,
      status: true,
      ownerName: true,
      assetType: { select: { name: true } },
    },
    orderBy: { hostname: "asc" },
  });

  const groups = new Map<string, { field: string; value: string; assets: DuplicateAssetRow[] }>();
  for (const asset of assets) {
    const keys: Array<[string, string | null]> = [
      ["serialNumber", asset.serialNumber],
      ["assetTag", asset.assetTag],
      ["hostname", asset.hostname],
    ];
    for (const [field, raw] of keys) {
      const value = raw?.trim();
      if (!value) continue;
      // Compare case-insensitively: the database unique indexes are
      // case-sensitive, so ABC / abc can coexist while still being duplicates.
      const key = `${field}:${value.toLowerCase()}`;
      const existing = groups.get(key) ?? { field, value, assets: [] };
      existing.assets.push(asset);
      groups.set(key, existing);
    }
  }

  return [...groups.values()]
    .filter((group) => group.assets.length > 1)
    .sort((a, b) => b.assets.length - a.assets.length || a.value.localeCompare(b.value));
}

async function countDuplicates(): Promise<number> {
  return (await groupDuplicates()).length;
}

export async function getDataQualitySummary() {
  const settings = await getSettings();
  const results = await Promise.all(
    DATA_QUALITY_ISSUES.map(async (definition) => ({
      ...definition,
      count: await prisma.asset.count({ where: { ...BASE, ...issueWhere(definition.key, settings.staleDays) } }),
    })),
  );
  return {
    totalAssets: await prisma.asset.count({ where: BASE }),
    duplicateGroups: await countDuplicates(),
    issues: results,
  };
}

export async function listDataQualityIssues(
  key: DataQualityIssueKey,
  page: number,
  pageSize: number,
) {
  const settings = await getSettings();
  const where: Prisma.AssetWhereInput = { ...BASE, ...issueWhere(key, settings.staleDays) };
  const [total, items] = await prisma.$transaction([
    prisma.asset.count({ where }),
    prisma.asset.findMany({
      where,
      orderBy: [{ updatedAt: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: {
        id: true,
        hostname: true,
        displayName: true,
        assetTag: true,
        serialNumber: true,
        status: true,
        ownerName: true,
        ownerEmail: true,
        source: true,
        lastDiscoveredAt: true,
        environmentId: true,
        locationId: true,
        purchaseDate: true,
        purchasePrice: true,
        warrantyEnd: true,
        supportExpiry: true,
        licenseExpiry: true,
        endOfLife: true,
        updatedAt: true,
        assetType: { select: { id: true, name: true, category: true } },
      },
    }),
  ]);
  return { items, meta: buildMeta(total, page, pageSize) };
}

export async function listDuplicateGroups(page: number, pageSize: number) {
  const duplicates = await groupDuplicates();
  const total = duplicates.length;
  const start = (page - 1) * pageSize;
  return {
    items: duplicates.slice(start, start + pageSize),
    meta: buildMeta(total, page, pageSize),
  };
}
