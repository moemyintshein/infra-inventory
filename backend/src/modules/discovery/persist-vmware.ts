import type { AssetSource, Integration, RelationshipType } from "@prisma/client";
import type { Tx } from "../../lib/prisma";
import type { DiscoveredVmware } from "./types";

async function ensureRelationship(
  tx: Tx,
  sourceAssetId: string | null | undefined,
  targetAssetId: string | null | undefined,
  type: RelationshipType,
  source: AssetSource = "vmware",
): Promise<void> {
  if (!sourceAssetId || !targetAssetId || sourceAssetId === targetAssetId) return;
  await tx.assetRelationship.upsert({
    where: { sourceAssetId_targetAssetId_type: { sourceAssetId, targetAssetId, type } },
    create: { sourceAssetId, targetAssetId, type, verified: true, confidence: 100, source },
    update: {},
  });
}

function bigint(value: number | null | undefined): bigint | null {
  return value === null || value === undefined ? null : BigInt(Math.max(0, Math.round(value)));
}

function bytes(value: number | null | undefined): bigint {
  return BigInt(Math.max(0, Math.round(value ?? 0)));
}

function percent(total: number | null | undefined, used: number | null | undefined): number {
  if (!total || total <= 0) return 0;
  return Math.round(((used ?? 0) / total) * 10_000) / 100;
}

export async function applyVmware(
  tx: Tx,
  integration: Integration,
  virtualization: DiscoveredVmware,
  assetId: string | null,
): Promise<void> {
  const now = new Date();
  const managerData = virtualization.manager;

  const existingManager =
    (await tx.virtualizationManager.findFirst({ where: { integrationId: integration.id } })) ??
    (await tx.virtualizationManager.findFirst({ where: { name: managerData.name, deletedAt: null } })) ??
    (await tx.virtualizationManager.findFirst({ where: { endpoint: managerData.endpoint, deletedAt: null } }));
  if (existingManager?.integrationId && existingManager.integrationId !== integration.id) {
    throw new Error(
      `vCenter "${managerData.name}" is already linked to another integration. Rename or detach that vCenter record before running discovery.`,
    );
  }

  const managerValues = {
    name: managerData.name,
    endpoint: managerData.endpoint,
    version: managerData.version ?? null,
    managementIp: managerData.managementIp ?? null,
    connectionStatus: "connected" as const,
    integrationId: integration.id,
    ...(virtualization.entity === "vcenter" && assetId ? { assetId } : {}),
    lastSyncAt: now,
    lastTestedAt: now,
    deletedAt: null,
  };

  const manager = existingManager
    ? await tx.virtualizationManager.update({ where: { id: existingManager.id }, data: managerValues })
    : await tx.virtualizationManager.create({
        data: {
          ...managerValues,
          assetId: virtualization.entity === "vcenter" ? assetId : null,
        },
      });

  let datacenterId: string | null = null;
  let datacenterAssetId: string | null = null;
  if (virtualization.datacenter) {
    const datacenter = await tx.datacenter.upsert({
      where: {
        managerId_moRefId: {
          managerId: manager.id,
          moRefId: virtualization.datacenter.externalId,
        },
      },
      create: {
        managerId: manager.id,
        name: virtualization.datacenter.name,
        moRefId: virtualization.datacenter.externalId,
        assetId: virtualization.entity === "datacenter" ? assetId : null,
      },
      update: {
        name: virtualization.datacenter.name,
        ...(virtualization.entity === "datacenter" && assetId ? { assetId } : {}),
      },
    });
    datacenterId = datacenter.id;
    datacenterAssetId = datacenter.assetId;
  }

  let clusterId: string | null = null;
  let clusterAssetId: string | null = null;
  if (virtualization.cluster && datacenterId) {
    const cluster = await tx.cluster.upsert({
      where: {
        datacenterId_moRefId: {
          datacenterId,
          moRefId: virtualization.cluster.externalId,
        },
      },
      create: {
        datacenterId,
        name: virtualization.cluster.name,
        moRefId: virtualization.cluster.externalId,
        haEnabled: virtualization.cluster.haEnabled ?? false,
        drsEnabled: virtualization.cluster.drsEnabled ?? false,
        cpuCores: virtualization.cluster.cpuCores ?? null,
        memoryMb: virtualization.cluster.memoryMb ?? null,
        hostCount: virtualization.cluster.hostCount ?? 0,
        assetId: virtualization.entity === "cluster" ? assetId : null,
      },
      update: {
        name: virtualization.cluster.name,
        ...(virtualization.entity === "cluster" && assetId ? { assetId } : {}),
        ...(virtualization.cluster.haEnabled !== undefined ? { haEnabled: virtualization.cluster.haEnabled } : {}),
        ...(virtualization.cluster.drsEnabled !== undefined ? { drsEnabled: virtualization.cluster.drsEnabled } : {}),
        ...(virtualization.cluster.cpuCores !== undefined ? { cpuCores: virtualization.cluster.cpuCores } : {}),
        ...(virtualization.cluster.memoryMb !== undefined ? { memoryMb: virtualization.cluster.memoryMb } : {}),
        ...(virtualization.cluster.hostCount !== undefined && virtualization.cluster.hostCount !== null
          ? { hostCount: virtualization.cluster.hostCount }
          : {}),
      },
    });
    clusterId = cluster.id;
    clusterAssetId = cluster.assetId;
  }

  let datastoreAssetId: string | null = null;
  if (virtualization.datastore) {
    const datastore = virtualization.datastore;
    const free = bytes(datastore.freeBytes);
    const capacity = bytes(datastore.capacityBytes);
    const used = datastore.usedBytes !== undefined && datastore.usedBytes !== null ? bytes(datastore.usedBytes) : capacity > free ? capacity - free : 0n;
    const usage = datastore.usagePercent ?? percent(Number(capacity), Number(used));

    const datastoreRecord = await tx.datastore.upsert({
      where: {
        managerId_moRefId: {
          managerId: manager.id,
          moRefId: datastore.externalId,
        },
      },
      create: {
        managerId: manager.id,
        clusterId,
        assetId: virtualization.entity === "datastore" ? assetId : null,
        name: datastore.name,
        type: datastore.type ?? null,
        accessType: datastore.accessType ?? null,
        capacityBytes: capacity,
        usedBytes: used,
        freeBytes: free,
        usagePercent: usage,
        moRefId: datastore.externalId,
        lastSyncAt: now,
      },
      update: {
        clusterId,
        ...(virtualization.entity === "datastore" && assetId ? { assetId } : {}),
        name: datastore.name,
        type: datastore.type ?? null,
        accessType: datastore.accessType ?? null,
        capacityBytes: capacity,
        usedBytes: used,
        freeBytes: free,
        usagePercent: usage,
        lastSyncAt: now,
      },
    });
    datastoreAssetId = datastoreRecord.assetId;

    await tx.capacitySnapshot.create({
      data: {
        entityType: "datastore",
        entityId: datastoreRecord.id,
        totalBytes: capacity,
        usedBytes: used,
        freeBytes: free,
        usagePercent: usage,
      },
    });
  }

  let hypervisorAssetId: string | null = null;
  if (virtualization.hypervisor) {
    if (!assetId) throw new Error("A hypervisor asset is required before synchronising ESXi host data");
    hypervisorAssetId = assetId;
    const host = virtualization.hypervisor;
    const existing = await tx.hypervisor.findFirst({
      where: {
        OR: [{ managerId: manager.id, moRefId: host.externalId }, { assetId }],
      },
    });
    const data = {
      assetId,
      managerId: manager.id,
      clusterId,
      version: host.version ?? null,
      buildNumber: host.buildNumber ?? null,
      connectionState: host.connectionState ?? "unknown",
      cpuModel: host.cpuModel ?? null,
      cpuCores: host.cpuCores ?? null,
      memoryMb: host.memoryMb ?? null,
      vmCount: host.vmCount ?? 0,
      moRefId: host.externalId,
      lastSyncAt: now,
    };
    if (existing) {
      if (existing.assetId !== assetId) {
        const linked = await tx.hypervisor.findUnique({ where: { assetId } });
        if (linked && linked.id !== existing.id) {
          throw new Error(`Asset ${assetId} is already linked to another hypervisor`);
        }
      }
      await tx.hypervisor.update({ where: { id: existing.id }, data });
    } else {
      await tx.hypervisor.create({ data });
    }
  }

  if (virtualization.virtualMachine) {
    if (!assetId) throw new Error("A virtual machine asset is required before synchronising VM data");
    const vm = virtualization.virtualMachine;
    const hypervisor = vm.hypervisorExternalId
      ? await tx.hypervisor.findFirst({
          where: { managerId: manager.id, moRefId: vm.hypervisorExternalId },
          select: { id: true, assetId: true },
        })
      : null;

    const or = [
      ...(vm.instanceUuid ? [{ instanceUuid: vm.instanceUuid }] : []),
      ...(vm.biosUuid ? [{ biosUuid: vm.biosUuid }] : []),
      ...(vm.externalId ? [{ moRefId: vm.externalId }] : []),
      { assetId },
    ];
    const existing = await tx.virtualMachine.findFirst({ where: { OR: or } });
    const data = {
      assetId,
      managerId: manager.id,
      hypervisorId: hypervisor?.id ?? null,
      clusterId,
      guestOs: vm.guestOs ?? null,
      guestOsVersion: vm.guestOsVersion ?? null,
      powerState: vm.powerState ?? "unknown",
      vcpu: vm.vcpu ?? null,
      memoryMb: vm.memoryMb ?? null,
      ...(vm.provisionedDiskBytes !== undefined ? { provisionedDiskBytes: bigint(vm.provisionedDiskBytes) } : {}),
      ...(vm.usedDiskBytes !== undefined ? { usedDiskBytes: bigint(vm.usedDiskBytes) } : {}),
      biosUuid: vm.biosUuid ?? null,
      instanceUuid: vm.instanceUuid ?? null,
      moRefId: vm.externalId,
      toolsStatus: vm.toolsStatus ?? null,
      lastSyncAt: now,
    };

    let virtualMachineId: string;
    if (existing) {
      if (existing.assetId !== assetId) {
        const linked = await tx.virtualMachine.findUnique({ where: { assetId } });
        if (linked && linked.id !== existing.id) throw new Error(`Asset ${assetId} is already linked to another VM`);
      }
      const updated = await tx.virtualMachine.update({ where: { id: existing.id }, data });
      virtualMachineId = updated.id;
    } else {
      const created = await tx.virtualMachine.create({ data });
      virtualMachineId = created.id;
    }

    for (const datastoreExternalId of vm.datastoreExternalIds ?? []) {
      const datastore = await tx.datastore.findFirst({
        where: { managerId: manager.id, moRefId: datastoreExternalId },
        select: { id: true, assetId: true },
      });
      if (!datastore) continue;
      await tx.vMDataStore.upsert({
        where: { virtualMachineId_datastoreId: { virtualMachineId, datastoreId: datastore.id } },
        create: { virtualMachineId, datastoreId: datastore.id },
        update: {},
      });
      await ensureRelationship(tx, assetId, datastore.assetId, "uses_storage_from");
    }
    await ensureRelationship(tx, assetId, hypervisor?.assetId ?? null, "runs_on");
  }

  await ensureRelationship(tx, datacenterAssetId, manager.assetId, "managed_by");
  await ensureRelationship(tx, clusterAssetId, datacenterAssetId, "managed_by");
  await ensureRelationship(tx, hypervisorAssetId, clusterAssetId, "hosted_by");
  await ensureRelationship(tx, datastoreAssetId, manager.assetId, "managed_by");
  await ensureRelationship(tx, datastoreAssetId, clusterAssetId, "connected_to");
}
