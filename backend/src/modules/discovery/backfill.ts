import type { AssetSource } from "@prisma/client";
import { prisma } from "../../lib/prisma";

interface AssetInput {
  integrationId: string;
  assetTypeSlug: string;
  sourceRef: string;
  hostname: string;
  displayName: string;
  manufacturer: string;
  model?: string | null;
  managementIp?: string | null;
  diskBytes?: bigint | null;
  environmentId?: string | null;
  description?: string | null;
  source: AssetSource;
  lastDiscoveredAt?: Date | null;
}

async function ensureAsset(input: AssetInput): Promise<string> {
  const assetType = await prisma.assetType.findUnique({ where: { slug: input.assetTypeSlug }, select: { id: true } });
  if (!assetType) throw new Error(`Asset type "${input.assetTypeSlug}" is not configured. Run the seed first.`);

  const existing = await prisma.asset.findFirst({
    where: { discoveryIntegrationId: input.integrationId, sourceRef: input.sourceRef, deletedAt: null },
    select: { id: true },
  });
  const data = {
    hostname: input.hostname,
    displayName: input.displayName,
    assetTypeId: assetType.id,
    manufacturer: input.manufacturer,
    model: input.model ?? null,
    managementIp: input.managementIp ?? null,
    primaryIp: input.managementIp ?? null,
    diskBytes: input.diskBytes ?? null,
    environmentId: input.environmentId ?? null,
    description: input.description ?? null,
    source: input.source,
    sourceRef: input.sourceRef,
    discoveryIntegrationId: input.integrationId,
    lastDiscoveredAt: input.lastDiscoveredAt ?? new Date(),
    staleAt: null,
    status: "active" as const,
  };

  if (existing) {
    await prisma.asset.update({ where: { id: existing.id }, data });
    return existing.id;
  }
  const created = await prisma.asset.create({ data });
  return created.id;
}

async function ensureRelationship(
  sourceAssetId: string | null | undefined,
  targetAssetId: string | null | undefined,
  type: "managed_by" | "hosted_by" | "connected_to" | "runs_on" | "uses_storage_from",
  source: AssetSource,
): Promise<void> {
  if (!sourceAssetId || !targetAssetId || sourceAssetId === targetAssetId) return;
  await prisma.assetRelationship.upsert({
    where: { sourceAssetId_targetAssetId_type: { sourceAssetId, targetAssetId, type } },
    create: { sourceAssetId, targetAssetId, type, verified: true, confidence: 100, source },
    update: {},
  });
}

function endpointHost(endpoint: string, fallback: string): string {
  try {
    return new URL(endpoint).hostname;
  } catch {
    return fallback;
  }
}

async function backfillVmware(integrationId: string): Promise<number> {
  let created = 0;
  const manager = await prisma.virtualizationManager.findFirst({
    where: { integrationId, deletedAt: null },
    include: {
      datacenters: { include: { clusters: true } },
      hypervisors: { include: { asset: true } },
      virtualMachines: { include: { datastores: true } },
      datastores: true,
    },
  });
  if (!manager) return 0;

  const managerAssetId =
    manager.assetId ??
    (await ensureAsset({
      integrationId,
      assetTypeSlug: "vcenter",
      sourceRef: manager.id,
      hostname: endpointHost(manager.endpoint, manager.name),
      displayName: manager.name,
      manufacturer: "VMware",
      model: "vCenter Server",
      managementIp: endpointHost(manager.endpoint, manager.name),
      description: `vCenter discovered from ${manager.endpoint}`,
      source: "vmware",
      lastDiscoveredAt: manager.lastSyncAt,
    }));
  if (!manager.assetId) {
    await prisma.virtualizationManager.update({ where: { id: manager.id }, data: { assetId: managerAssetId } });
    created += 1;
  }

  const datastoreAssetIds = new Map<string, string>();
  for (const datastore of manager.datastores) {
    const datastoreAssetId =
      datastore.assetId ??
      (await ensureAsset({
        integrationId,
        assetTypeSlug: "datastore",
        sourceRef: datastore.moRefId ?? datastore.id,
        hostname: `${datastore.name}@${manager.name}`,
        displayName: datastore.name,
        manufacturer: "VMware",
        model: datastore.type ?? "Datastore",
        diskBytes: datastore.capacityBytes,
        source: "vmware",
        lastDiscoveredAt: datastore.lastSyncAt,
      }));
    if (!datastore.assetId) {
      await prisma.datastore.update({ where: { id: datastore.id }, data: { assetId: datastoreAssetId } });
      created += 1;
    }
    datastoreAssetIds.set(datastore.id, datastoreAssetId);
  }

  for (const datacenter of manager.datacenters) {
    const datacenterAssetId =
      datacenter.assetId ??
      (await ensureAsset({
        integrationId,
        assetTypeSlug: "datacenter",
        sourceRef: datacenter.moRefId ?? datacenter.id,
        hostname: `${datacenter.name}@${manager.name}`,
        displayName: datacenter.name,
        manufacturer: "VMware",
        model: "Datacenter",
        source: "vmware",
      }));
    if (!datacenter.assetId) {
      await prisma.datacenter.update({ where: { id: datacenter.id }, data: { assetId: datacenterAssetId } });
      created += 1;
    }
    await ensureRelationship(datacenterAssetId, managerAssetId, "managed_by", "vmware");

    for (const cluster of datacenter.clusters) {
      const clusterAssetId =
        cluster.assetId ??
        (await ensureAsset({
          integrationId,
          assetTypeSlug: "cluster",
          sourceRef: cluster.moRefId ?? cluster.id,
          hostname: `${cluster.name}@${datacenter.name}@${manager.name}`,
          displayName: cluster.name,
          manufacturer: "VMware",
          model: "VMware Cluster",
          source: "vmware",
        }));
      if (!cluster.assetId) {
        await prisma.cluster.update({ where: { id: cluster.id }, data: { assetId: clusterAssetId } });
        created += 1;
      }
      await ensureRelationship(clusterAssetId, datacenterAssetId, "managed_by", "vmware");
      for (const datastore of manager.datastores.filter((row) => row.clusterId === cluster.id)) {
        await ensureRelationship(datastoreAssetIds.get(datastore.id), clusterAssetId, "connected_to", "vmware");
      }
    }
  }

  for (const datastore of manager.datastores) {
    await ensureRelationship(datastoreAssetIds.get(datastore.id), managerAssetId, "managed_by", "vmware");
    const cluster = manager.datacenters.flatMap((dc) => dc.clusters).find((row) => row.id === datastore.clusterId);
    if (cluster?.assetId) await ensureRelationship(datastoreAssetIds.get(datastore.id), cluster.assetId, "connected_to", "vmware");
  }

  for (const hypervisor of manager.hypervisors) {
    const cluster = manager.datacenters.flatMap((dc) => dc.clusters).find((row) => row.id === hypervisor.clusterId);
    if (cluster?.assetId) await ensureRelationship(hypervisor.assetId, cluster.assetId, "hosted_by", "vmware");
  }

  for (const vm of manager.virtualMachines) {
    const hypervisor = manager.hypervisors.find((row) => row.id === vm.hypervisorId);
    if (hypervisor?.assetId) await ensureRelationship(vm.assetId, hypervisor.assetId, "runs_on", "vmware");
    for (const link of vm.datastores) {
      await ensureRelationship(vm.assetId, datastoreAssetIds.get(link.datastoreId), "uses_storage_from", "vmware");
    }
  }

  return created;
}

async function backfillStorage(integrationId: string): Promise<number> {
  let created = 0;
  const systems = await prisma.storageSystem.findMany({
    where: { integrationId, deletedAt: null },
    include: { pools: true, volumes: true },
  });

  for (const system of systems) {
    const systemAssetId =
      system.assetId ??
      (await ensureAsset({
        integrationId,
        assetTypeSlug: "storage_system",
        sourceRef: system.serialNumber ?? system.managementIp ?? system.name,
        hostname: system.managementIp ?? system.name.toLowerCase().replace(/[^a-z0-9.-]+/g, "-"),
        displayName: system.name,
        manufacturer: system.vendor,
        model: system.model,
        managementIp: system.managementIp,
        diskBytes: system.totalBytes,
        environmentId: system.environmentId,
        description: system.description,
        source: "storage_api",
        lastDiscoveredAt: system.lastSyncAt,
      }));
    if (!system.assetId) {
      await prisma.storageSystem.update({ where: { id: system.id }, data: { assetId: systemAssetId } });
      created += 1;
    }

    const poolAssetIds = new Map<string, string>();
    for (const pool of system.pools) {
      const poolAssetId =
        pool.assetId ??
        (await ensureAsset({
          integrationId,
          assetTypeSlug: "storage_pool",
          sourceRef: `${system.name}:${pool.externalId ?? pool.name}`,
          hostname: `${system.name}/${pool.name}`,
          displayName: pool.name,
          manufacturer: system.vendor,
          model: pool.poolType ?? "Storage Pool",
          diskBytes: pool.totalBytes,
          environmentId: system.environmentId,
          description: `Storage pool on ${system.name}`,
          source: "storage_api",
        }));
      if (!pool.assetId) {
        await prisma.storagePool.update({ where: { id: pool.id }, data: { assetId: poolAssetId } });
        created += 1;
      }
      poolAssetIds.set(pool.id, poolAssetId);
      await ensureRelationship(poolAssetId, systemAssetId, "managed_by", "storage_api");
    }

    for (const volume of system.volumes) {
      const volumeAssetId =
        volume.assetId ??
        (await ensureAsset({
          integrationId,
          assetTypeSlug: "storage_volume",
          sourceRef: `${system.name}:${volume.storagePoolId ?? "unassigned"}:${volume.externalId ?? volume.name}`,
          hostname: `${system.name}/${system.pools.find((pool) => pool.id === volume.storagePoolId)?.name ?? "unassigned"}/${volume.name}`,
          displayName: volume.name,
          manufacturer: system.vendor,
          model: volume.provisioningType ?? "Storage Volume",
          diskBytes: volume.capacityBytes,
          environmentId: system.environmentId,
          description: `Storage volume on ${system.name}`,
          source: "storage_api",
        }));
      if (!volume.assetId) {
        await prisma.storageVolume.update({ where: { id: volume.id }, data: { assetId: volumeAssetId } });
        created += 1;
      }
      const poolAssetId = volume.storagePoolId ? poolAssetIds.get(volume.storagePoolId) : null;
      if (poolAssetId) await ensureRelationship(volumeAssetId, poolAssetId, "hosted_by", "storage_api");
      else await ensureRelationship(volumeAssetId, systemAssetId, "managed_by", "storage_api");
    }
  }

  return created;
}

export async function backfillDiscoveryAssets() {
  const integrations = await prisma.integration.findMany({ where: { deletedAt: null } });
  const summary = { vmware: 0, storage: 0, integrations: integrations.length };

  for (const integration of integrations) {
    if (integration.type === "vmware") {
      summary.vmware += await backfillVmware(integration.id);
      continue;
    }
    if (
      integration.type === "storage_powerstore" ||
      integration.type === "storage_unity" ||
      integration.type === "storage_powerprotect"
    ) {
      summary.storage += await backfillStorage(integration.id);
    }
  }

  return summary;
}
