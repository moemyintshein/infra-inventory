import { Prisma, type AssetStatus, type AssetSource } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { buildOrderBy, contains, type OrderBy } from "../../lib/query";
import type { ListMeta } from "@infravault/shared";
import { buildMeta } from "@infravault/shared";
import { tagsForEntities, type TagSummary } from "../tags/tags.service";
import {
  customFieldsForAssets,
  getAssetCustomFields,
  type CustomFieldEntry,
} from "../custom-fields/custom-fields.service";

export interface AssetListFilters {
  page: number;
  pageSize: number;
  sort?: string;
  q?: string;
  assetTypeId?: string;
  category?: string;
  environmentId?: string;
  locationId?: string;
  rackId?: string;
  status?: string;
  source?: string;
  owner?: string;
  archived?: boolean;
  unowned?: boolean;
  staleDays?: number;
  tagIds?: string[];
  tagMode?: "any" | "all";
}

export const assetListInclude = {
  assetType: { select: { id: true, name: true, category: true, slug: true } },
  environment: { select: { id: true, name: true, slug: true, color: true } },
  location: { select: { id: true, name: true, code: true } },
  rack: { select: { id: true, name: true } },
  operatingSystem: { select: { id: true, name: true, version: true } },
} satisfies Prisma.AssetInclude;

export type AssetListRow = Prisma.AssetGetPayload<{ include: typeof assetListInclude }>;

export const assetDetailInclude = {
  assetType: true,
  environment: true,
  location: true,
  rack: true,
  operatingSystem: true,
  createdBy: { select: { id: true, email: true, firstName: true, lastName: true } },
  updatedBy: { select: { id: true, email: true, firstName: true, lastName: true } },
  serverDetail: true,
  hypervisor: {
    include: {
      cluster: { include: { datacenter: { include: { manager: true } } } },
      manager: true,
    },
  },
  virtualMachine: {
    include: {
      hypervisor: { include: { asset: { select: { id: true, hostname: true } } } },
      cluster: true,
      manager: true,
      datastores: { include: { datastore: { select: { id: true, name: true, capacityBytes: true, usedBytes: true } } } },
    },
  },
  storageSystem: {
    include: {
      pools: { orderBy: { name: "asc" } },
      volumes: { include: { storagePool: { select: { id: true, name: true } }, mappings: true }, orderBy: { name: "asc" }, take: 200 },
    },
  },
  networkDevice: true,
  datastore: { include: { cluster: true } },
  interfaces: { include: { vlan: { select: { id: true, vlanId: true, name: true } } }, orderBy: { name: "asc" } },
  ipAddresses: { include: { subnet: true, vlan: true }, orderBy: { address: "asc" } },
  applicationServers: { include: { application: { select: { id: true, name: true, code: true, criticality: true, status: true } }, environment: true } },
  assetServices: { include: { service: true }, orderBy: { createdAt: "asc" } },
  ports: { orderBy: [{ portNumber: "asc" }, { protocol: "asc" }] },
  webServices: { orderBy: { name: "asc" } },
  relationshipsOut: {
    include: {
      targetAsset: {
        select: { id: true, hostname: true, displayName: true, status: true, assetType: { select: { name: true, category: true } } },
      },
    },
    orderBy: { createdAt: "desc" },
  },
  relationshipsIn: {
    include: {
      sourceAsset: {
        select: { id: true, hostname: true, displayName: true, status: true, assetType: { select: { name: true, category: true } } },
      },
    },
    orderBy: { createdAt: "desc" },
  },
  documents: { where: { deletedAt: null }, select: { id: true, title: true, category: true, updatedAt: true }, orderBy: { updatedAt: "desc" } },
  maintenanceRecords: { where: { deletedAt: null }, orderBy: { startTime: "desc" }, take: 20 },
  discoveryResults: {
    orderBy: { createdAt: "desc" },
    take: 25,
    include: { job: { select: { id: true, source: true, status: true, createdAt: true } } },
  },
} satisfies Prisma.AssetInclude;

export type AssetDetail = Prisma.AssetGetPayload<{ include: typeof assetDetailInclude }>;

const SORTABLE = ["hostname", "displayName", "status", "createdAt", "updatedAt", "lastDiscoveredAt", "assetTag", "assetCode", "assetCategory", "primaryIp", "serialNumber"];

export function buildAssetWhere(filters: AssetListFilters): Prisma.AssetWhereInput {
  const where: Prisma.AssetWhereInput = {
    deletedAt: null,
    ...(filters.assetTypeId ? { assetTypeId: filters.assetTypeId } : {}),
    ...(filters.category ? { assetType: { category: filters.category as never } } : {}),
    ...(filters.environmentId ? { environmentId: filters.environmentId } : {}),
    ...(filters.locationId ? { locationId: filters.locationId } : {}),
    ...(filters.rackId ? { rackId: filters.rackId } : {}),
    ...(filters.status ? { status: filters.status as AssetStatus } : {}),
    ...(filters.source ? { source: filters.source as AssetSource } : {}),
    ...(filters.owner
      ? {
          OR: [
            { ownerName: contains(filters.owner) },
            { ownerEmail: contains(filters.owner) },
          ],
        }
      : {}),
    ...(filters.unowned
      ? {
          AND: [{ OR: [{ ownerName: null }, { ownerName: "" }] }, { OR: [{ ownerEmail: null }, { ownerEmail: "" }] }],
        }
      : {}),
    ...(filters.staleDays
      ? {
          AND: [
            {
              OR: [{ lastDiscoveredAt: null }, { lastDiscoveredAt: { lt: new Date(Date.now() - filters.staleDays * 86_400_000) } }],
            },
            { source: { not: "manual" } },
          ],
        }
      : {}),
  };

  if (filters.archived === true) {
    where.status = "archived";
  } else if (filters.archived === false) {
    where.status = where.status ?? { not: "archived" };
  }

  if (filters.q) {
    const q = filters.q;
    where.AND = [
      ...(Array.isArray(where.AND) ? where.AND : where.AND ? [where.AND] : []),
      {
        OR: [
          { hostname: contains(q) },
          { displayName: contains(q) },
          { assetTag: contains(q) },
          { serialNumber: contains(q) },
          { primaryIp: contains(q) },
          { managementIp: contains(q) },
          { ownerName: contains(q) },
          { businessApplication: contains(q) },
          { assetCode: contains(q) },
          { assetCategory: contains(q) },
          { model: contains(q) },
        ],
      },
    ];
  }

  return where;
}

export type AssetWithTags<T> = T & { tags: TagSummary[]; customFields: CustomFieldEntry[] };

async function applyTagFilter(where: Prisma.AssetWhereInput, filters: AssetListFilters): Promise<void> {
  if (!filters.tagIds?.length) return;
  const tagIds = [...new Set(filters.tagIds)];
  const groups = await prisma.tagAssignment.groupBy({
    by: ["entityId"],
    where: { entityType: "asset", tagId: { in: tagIds } },
    _count: { tagId: true },
  });

  const matchingIds = groups
    .filter((group) => (filters.tagMode === "all" ? group._count.tagId === tagIds.length : true))
    .map((group) => group.entityId);

  const existing = Array.isArray(where.AND) ? where.AND : where.AND ? [where.AND] : [];
  where.AND = [...existing, { id: { in: matchingIds } }];
}

export async function listAssets(
  filters: AssetListFilters,
): Promise<{ items: Array<AssetWithTags<AssetListRow>>; meta: ListMeta }> {
  const where = buildAssetWhere(filters);
  await applyTagFilter(where, filters);
  const orderBy: OrderBy = buildOrderBy(filters.sort, SORTABLE, { updatedAt: "desc" });

  const [total, items] = await prisma.$transaction([
    prisma.asset.count({ where }),
    prisma.asset.findMany({
      where,
      include: assetListInclude,
      orderBy,
      skip: (filters.page - 1) * filters.pageSize,
      take: filters.pageSize,
    }),
  ]);

  const ids = items.map((item) => item.id);
  const [tagMap, customFieldMap] = await Promise.all([
    tagsForEntities("asset", ids),
    customFieldsForAssets(ids, { onlyShowInList: true }),
  ]);
  const withMetadata = items.map((item) => ({
    ...item,
    tags: tagMap.get(item.id) ?? [],
    customFields: customFieldMap.get(item.id) ?? [],
  }));
  return { items: withMetadata, meta: buildMeta(total, filters.page, filters.pageSize) };
}

export async function findAssetDetail(id: string, includeDeleted = false): Promise<AssetWithTags<AssetDetail> | null> {
  const asset = await prisma.asset.findFirst({
    where: { id, ...(includeDeleted ? {} : { deletedAt: null }) },
    include: assetDetailInclude,
  });
  if (!asset) return null;
  const [tagMap, customFields] = await Promise.all([
    tagsForEntities("asset", [asset.id]),
    getAssetCustomFields(asset.id),
  ]);
  return { ...asset, tags: tagMap.get(asset.id) ?? [], customFields };
}

export async function findAssetById(id: string): Promise<AssetWithTags<AssetListRow> | null> {
  const asset = await prisma.asset.findFirst({ where: { id, deletedAt: null }, include: assetListInclude });
  if (!asset) return null;
  const [tagMap, customFieldMap] = await Promise.all([
    tagsForEntities("asset", [asset.id]),
    customFieldsForAssets([asset.id], { onlyShowInList: true }),
  ]);
  return { ...asset, tags: tagMap.get(asset.id) ?? [], customFields: customFieldMap.get(asset.id) ?? [] };
}

export async function findAssetAnyState(id: string) {
  return prisma.asset.findUnique({ where: { id } });
}

/** Lightweight typeahead used by relationship/application forms. */
export async function lookupAssets(q: string | undefined, limit = 30) {
  return prisma.asset.findMany({
    where: {
      deletedAt: null,
      status: { not: "archived" },
      ...(q
        ? {
            OR: [{ hostname: contains(q) }, { displayName: contains(q) }, { assetTag: contains(q) }, { assetCode: contains(q) }, { assetCategory: contains(q) }, { primaryIp: contains(q) }],
          }
        : {}),
    },
    select: {
      id: true,
      hostname: true,
      displayName: true,
      primaryIp: true,
      status: true,
      assetType: { select: { name: true, category: true } },
    },
    orderBy: { hostname: "asc" },
    take: limit,
  });
}
