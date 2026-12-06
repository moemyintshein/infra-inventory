import { Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { getSettings } from "../../lib/settings";

export interface DashboardFilters {
  environmentId?: string;
  locationId?: string;
  assetTypeId?: string;
  status?: string;
}

function assetWhere(filters: DashboardFilters): Prisma.AssetWhereInput {
  return {
    deletedAt: null,
    ...(filters.environmentId ? { environmentId: filters.environmentId } : {}),
    ...(filters.locationId ? { locationId: filters.locationId } : {}),
    ...(filters.assetTypeId ? { assetTypeId: filters.assetTypeId } : {}),
    status: filters.status ? (filters.status as never) : { not: "archived" },
  };
}

async function countCategory(where: Prisma.AssetWhereInput, categories: string[]): Promise<number> {
  return prisma.asset.count({ where: { ...where, assetType: { category: { in: categories as never } } } });
}

export async function getSummary(filters: DashboardFilters) {
  const where = assetWhere(filters);

  const [
    totalAssets,
    physicalServers,
    virtualMachines,
    vmwareHosts,
    storageSystems,
    networkDevices,
    applications,
    activeServices,
    archivedAssets,
    kubernetesClusters,
    kubernetesNodes,
    kubernetesPods,
  ] = await Promise.all([
    prisma.asset.count({ where }),
    countCategory(where, ["physical_server"]),
    countCategory(where, ["virtual_machine"]),
    countCategory(where, ["hypervisor"]),
    prisma.storageSystem.count({
      where: {
        deletedAt: null,
        AND: [{ OR: [{ assetId: null }, { asset: { deletedAt: null } }] }],
        ...(filters.environmentId ? { environmentId: filters.environmentId } : {}),
        ...(filters.locationId ? { locationId: filters.locationId } : {}),
      },
    }),
    prisma.networkDevice.count({
      where: {
        deletedAt: null,
        AND: [{ OR: [{ assetId: null }, { asset: { deletedAt: null } }] }],
        ...(filters.environmentId ? { environmentId: filters.environmentId } : {}),
        ...(filters.locationId ? { locationId: filters.locationId } : {}),
      },
    }),
    prisma.application.count({
      where: {
        deletedAt: null,
        ...(filters.environmentId ? { environmentId: filters.environmentId } : {}),
      },
    }),
    prisma.assetService.count({
      where: {
        runningStatus: "running",
        asset: { deletedAt: null, ...(filters.environmentId ? { environmentId: filters.environmentId } : {}) },
      },
    }),
    prisma.asset.count({ where: { deletedAt: null, status: "archived" } }),
    prisma.kubernetesCluster.count({ where: { deletedAt: null } }),
    prisma.kubernetesNode.count({ where: { cluster: { deletedAt: null } } }),
    prisma.kubernetesPod.count({ where: { cluster: { deletedAt: null } } }),
  ]);

  return {
    totalAssets,
    physicalServers,
    virtualMachines,
    vmwareHosts,
    storageSystems,
    networkDevices,
    applications,
    activeServices,
    archivedAssets,
    kubernetesClusters,
    kubernetesNodes,
    kubernetesPods,
  };
}

export async function getCharts(filters: DashboardFilters) {
  const where = assetWhere(filters);

  const [byEnvironmentRows, byTypeRows, byOsRows, storageSystems, discoveryRows] = await Promise.all([
    prisma.asset.groupBy({ by: ["environmentId"], where, _count: { _all: true } }),
    prisma.asset.groupBy({ by: ["assetTypeId"], where, _count: { _all: true } }),
    prisma.asset.groupBy({ by: ["operatingSystemId"], where, _count: { _all: true } }),
    prisma.storageSystem.findMany({
      where: {
        deletedAt: null,
        // Keep the dashboard consistent with the storage list: a system whose
        // asset was removed is no longer part of inventory.
        AND: [{ OR: [{ assetId: null }, { asset: { deletedAt: null } }] }],
        ...(filters.environmentId ? { environmentId: filters.environmentId } : {}),
      },
      select: { id: true, name: true, vendor: true, totalBytes: true, usedBytes: true, freeBytes: true, usagePercent: true, healthStatus: true },
      orderBy: { totalBytes: "desc" },
      take: 10,
    }),
    prisma.discoveryJob.groupBy({
      by: ["status"],
      _count: { _all: true },
      where: { createdAt: { gte: new Date(Date.now() - 90 * 86_400_000) } },
    }),
  ]);

  const [environments, assetTypes, operatingSystems] = await Promise.all([
    prisma.environment.findMany({ select: { id: true, name: true, color: true } }),
    prisma.assetType.findMany({ select: { id: true, name: true, category: true } }),
    prisma.operatingSystem.findMany({ select: { id: true, name: true, version: true, family: true } }),
  ]);

  const envById = new Map(environments.map((env) => [env.id, env]));
  const typeById = new Map(assetTypes.map((type) => [type.id, type]));
  const osById = new Map(operatingSystems.map((os) => [os.id, os]));

  const byEnvironment = byEnvironmentRows
    .map((row) => ({
      key: row.environmentId ?? "unassigned",
      name: row.environmentId ? (envById.get(row.environmentId)?.name ?? "Unknown") : "Unassigned",
      color: row.environmentId ? (envById.get(row.environmentId)?.color ?? "#94a3b8") : "#94a3b8",
      value: row._count._all,
    }))
    .sort((a, b) => b.value - a.value);

  const byType = byTypeRows
    .map((row) => ({
      key: row.assetTypeId,
      name: typeById.get(row.assetTypeId)?.name ?? "Unknown",
      category: typeById.get(row.assetTypeId)?.category ?? "other",
      value: row._count._all,
    }))
    .sort((a, b) => b.value - a.value);

  const byOperatingSystem = byOsRows
    .map((row) => {
      const os = row.operatingSystemId ? osById.get(row.operatingSystemId) : undefined;
      return {
        key: row.operatingSystemId ?? "unknown",
        name: os ? `${os.name} ${os.version}` : "Not recorded",
        family: os?.family ?? "unknown",
        value: row._count._all,
      };
    })
    .sort((a, b) => b.value - a.value);

  const distributionMap = new Map<string, number>();
  for (const item of byType) {
    distributionMap.set(item.category, (distributionMap.get(item.category) ?? 0) + item.value);
  }
  const distribution = [...distributionMap.entries()]
    .map(([category, value]) => ({ key: category, name: category, value }))
    .sort((a, b) => b.value - a.value);

  const totalStorageBytes = storageSystems.reduce((sum, system) => sum + system.totalBytes, 0n);
  const usedStorageBytes = storageSystems.reduce((sum, system) => sum + system.usedBytes, 0n);

  return {
    byEnvironment,
    byType,
    byOperatingSystem,
    distribution,
    storage: {
      systems: storageSystems,
      totalBytes: totalStorageBytes.toString(),
      usedBytes: usedStorageBytes.toString(),
      freeBytes: (totalStorageBytes - usedStorageBytes).toString(),
      usagePercent: totalStorageBytes > 0n ? Number((usedStorageBytes * 10_000n) / totalStorageBytes) / 100 : 0,
    },
    discovery: discoveryRows.map((row) => ({ key: row.status, name: row.status, value: row._count._all })),
  };
}

export async function getRecentActivity(filters: DashboardFilters) {
  const where = assetWhere(filters);
  const settings = await getSettings();
  const now = new Date();
  const staleCutoff = new Date(Date.now() - settings.staleDays * 86_400_000);

  const [recentAssets, recentlyUpdated, recentJobs, attention, upcomingMaintenance, recentAudit, recentDocuments] =
    await Promise.all([
      prisma.asset.findMany({
        where,
        select: { id: true, hostname: true, displayName: true, status: true, createdAt: true, assetType: { select: { name: true, category: true } } },
        orderBy: { createdAt: "desc" },
        take: 6,
      }),
      prisma.asset.findMany({
        where,
        select: { id: true, hostname: true, displayName: true, status: true, updatedAt: true, assetType: { select: { name: true, category: true } } },
        orderBy: { updatedAt: "desc" },
        take: 6,
      }),
      prisma.discoveryJob.findMany({
        orderBy: { createdAt: "desc" },
        take: 6,
        select: {
          id: true,
          source: true,
          status: true,
          mode: true,
          createdAt: true,
          finishedAt: true,
          createdCount: true,
          updatedCount: true,
          errorCount: true,
          integration: { select: { id: true, name: true, type: true } },
        },
      }),
      prisma.asset.findMany({
        where: {
          ...where,
          OR: [
            { status: "maintenance" },
            { status: "inactive" },
            { ownerName: null },
            { ownerEmail: null },
            { source: { not: "manual" }, OR: [{ lastDiscoveredAt: null }, { lastDiscoveredAt: { lt: staleCutoff } }] },
          ],
        },
        select: {
          id: true,
          hostname: true,
          displayName: true,
          status: true,
          ownerName: true,
          lastDiscoveredAt: true,
          source: true,
          assetType: { select: { name: true, category: true } },
        },
        orderBy: { updatedAt: "desc" },
        take: 6,
      }),
      prisma.maintenanceRecord.findMany({
        where: { deletedAt: null, endTime: null, startTime: { gte: now } },
        include: { asset: { select: { id: true, hostname: true, displayName: true } } },
        orderBy: { startTime: "asc" },
        take: 5,
      }),
      prisma.auditLog.findMany({
        orderBy: { createdAt: "desc" },
        take: 6,
        select: { id: true, action: true, entityType: true, entityId: true, actorEmail: true, createdAt: true },
      }),
      prisma.document.findMany({
        where: { deletedAt: null },
        select: { id: true, title: true, category: true, updatedAt: true, owner: { select: { id: true, email: true } } },
        orderBy: { updatedAt: "desc" },
        take: 5,
      }),
    ]);

  return {
    recentAssets,
    recentlyUpdated,
    recentJobs,
    attention,
    upcomingMaintenance,
    recentAudit,
    recentDocuments,
    staleDays: settings.staleDays,
  };
}

export async function getDashboard(filters: DashboardFilters) {
  const [summary, charts, recent] = await Promise.all([getSummary(filters), getCharts(filters), getRecentActivity(filters)]);
  return { summary, charts, recent };
}

export async function getCapacityHistory(entityType: string, entityId: string, days = 30) {
  const since = new Date(Date.now() - days * 86_400_000);
  const rows = await prisma.capacitySnapshot.findMany({
    where: { entityType, entityId, capturedAt: { gte: since } },
    orderBy: { capturedAt: "asc" },
  });
  return rows;
}
