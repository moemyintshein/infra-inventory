import { afterAll, describe, expect, it } from "vitest";
import supertest from "supertest";
import { app, cleanupUsers, login, prisma, createTestUser } from "../helpers";
import { processDiscoveryJob } from "../../src/modules/discovery/processor";
import { closeDiscoveryQueue, removeDiscoveryJob, removeDiscoverySchedule } from "../../src/lib/queue";
import { runScheduledDiscovery } from "../../src/modules/discovery/discovery.service";
import { backfillDiscoveryAssets } from "../../src/modules/discovery/backfill";

const request = supertest(app);
const stamp = Date.now();
const prefix = `test-disc-${stamp}`;
const createdJobs: string[] = [];

async function adminToken(): Promise<string> {
  const user = await createTestUser("administrator");
  await login(user);
  return user.token!;
}

async function createIntegration(token: string, hosts: Array<Record<string, unknown>>): Promise<string> {
  const response = await request
    .post("/api/v1/integrations")
    .set("authorization", `Bearer ${token}`)
    .send({
      name: `${prefix}-${Math.random().toString(36).slice(2, 8)}`,
      type: "device_import",
      config: { hosts },
      isEnabled: true,
    });
  expect(response.status).toBe(201);
  return response.body.data.id as string;
}

afterAll(async () => {
  for (const id of createdJobs) await removeDiscoveryJob(id).catch(() => undefined);
  await closeDiscoveryQueue();

  const integrations = await prisma.integration.findMany({ where: { name: { startsWith: prefix } }, select: { id: true } });
  const integrationIds = integrations.map((integration) => integration.id);
  const assets = await prisma.asset.findMany({
    where: { OR: [{ hostname: { startsWith: prefix } }, { discoveryIntegrationId: { in: integrationIds } }] },
    select: { id: true },
  });
  const assetIds = assets.map((asset) => asset.id);
  const managerIds = (
    await prisma.virtualizationManager.findMany({
      where: { integrationId: { in: integrationIds } },
      select: { id: true },
    })
  ).map((manager) => manager.id);
  const datastoreIds = (
    await prisma.datastore.findMany({ where: { managerId: { in: managerIds } }, select: { id: true } })
  ).map((datastore) => datastore.id);
  const storageSystems = await prisma.storageSystem.findMany({
    where: { OR: [{ integrationId: { in: integrationIds } }, { assetId: { in: assetIds } }] },
    select: { id: true },
  });
  const storageIds = storageSystems.map((system) => system.id);
  const storagePoolIds = (
    await prisma.storagePool.findMany({ where: { storageSystemId: { in: storageIds } }, select: { id: true } })
  ).map((pool) => pool.id);

  await prisma.capacitySnapshot.deleteMany({
    where: {
      OR: [
        { entityType: "datastore", entityId: { in: datastoreIds } },
        { entityType: "storage_system", entityId: { in: storageIds } },
        { entityType: "storage_pool", entityId: { in: storagePoolIds } },
      ],
    },
  });
  await prisma.storageHostMapping.deleteMany({ where: { volume: { storageSystemId: { in: storageIds } } } });
  await prisma.storageVolume.deleteMany({ where: { storageSystemId: { in: storageIds } } });
  await prisma.storagePool.deleteMany({ where: { storageSystemId: { in: storageIds } } });
  await prisma.storageSystem.deleteMany({ where: { id: { in: storageIds } } });
  await prisma.networkDevice.deleteMany({
    where: { OR: [{ hostname: { startsWith: prefix } }, { assetId: { in: assetIds } }] },
  });
  await prisma.vLAN.deleteMany({ where: { name: { startsWith: prefix } } });
  const schedules = await prisma.discoverySchedule.findMany({
    where: { integration: { name: { startsWith: prefix } } },
    select: { id: true },
  });
  for (const schedule of schedules) await removeDiscoverySchedule(schedule.id).catch(() => undefined);
  await prisma.discoverySchedule.deleteMany({ where: { integration: { name: { startsWith: prefix } } } });
  await prisma.vMDataStore.deleteMany({ where: { virtualMachine: { assetId: { in: assetIds } } } });
  await prisma.virtualMachine.deleteMany({ where: { assetId: { in: assetIds } } });
  await prisma.hypervisor.deleteMany({ where: { assetId: { in: assetIds } } });
  await prisma.datastore.deleteMany({ where: { managerId: { in: managerIds } } });
  await prisma.cluster.deleteMany({ where: { datacenter: { managerId: { in: managerIds } } } });
  await prisma.datacenter.deleteMany({ where: { managerId: { in: managerIds } } });
  await prisma.virtualizationManager.deleteMany({ where: { id: { in: managerIds } } });
  await prisma.iPAddress.deleteMany({ where: { assetId: { in: assetIds } } });
  await prisma.fieldProvenance.deleteMany({ where: { entityType: "asset", entityId: { in: assetIds } } });
  await prisma.discoveryJob.deleteMany({ where: { integration: { name: { startsWith: prefix } } } });
  await prisma.integration.deleteMany({ where: { name: { startsWith: prefix } } });
  await prisma.asset.deleteMany({ where: { id: { in: assetIds } } });
  await prisma.notification.deleteMany({ where: { type: "discovery", title: { contains: "Discovery" } } });
  await cleanupUsers();
  await prisma.$disconnect();
});

describe("discovery core", () => {
  it("creates, previews and idempotently synchronises imported hosts", async () => {
    const token = await adminToken();
    const integrationId = await createIntegration(token, [
      {
        externalId: `${prefix}-host-1`,
        hostname: `${prefix}-host-1.example.com`,
        assetTypeSlug: "physical_server",
        fields: {
          manufacturer: "Dell",
          model: "PowerEdge R760",
          serialNumber: `${prefix}-serial-1`,
          managementIp: "192.0.2.10",
          primaryIp: "192.0.2.11",
          environmentName: "Production",
          cpuCores: 32,
          memoryMb: 131072,
          ownerName: "Platform Team",
        },
        operatingSystem: { name: "Ubuntu Linux", version: "24.04", family: "linux" },
        serverDetail: { formFactor: "2U", cpuSockets: 2, biosVersion: "2.1.0", powerState: "On" },
        interfaces: [
          { name: "eth0", macAddress: "aa:bb:cc:dd:ee:01", ipAddress: "192.0.2.11", status: "up", speedMbps: 10000 },
        ],
        ipAddresses: [{ address: "192.0.2.11", hostname: `${prefix}-host-1.example.com`, interfaceName: "eth0" }],
        services: [{ name: "nginx", version: "1.26", startupType: "automatic", runningStatus: "running" }],
        ports: [{ portNumber: 443, protocol: "tcp", listeningStatus: "listening", processName: "nginx" }],
      },
    ]);

    const queued = await request
      .post("/api/v1/discovery/jobs")
      .set("authorization", `Bearer ${token}`)
      .send({ integrationId, mode: "full" });
    expect(queued.status).toBe(202);
    const jobId = queued.body.data.id as string;
    createdJobs.push(jobId);

    await processDiscoveryJob(jobId);

    const job = await prisma.discoveryJob.findUniqueOrThrow({ where: { id: jobId } });
    expect(job.status).toBe("completed");
    expect(job.createdCount).toBe(1);
    expect(job.errorCount).toBe(0);
    expect((await prisma.integration.findUniqueOrThrow({ where: { id: integrationId } })).lastSyncAt).toBeTruthy();

    const asset = await prisma.asset.findFirstOrThrow({
      where: { hostname: `${prefix}-host-1.example.com` },
      include: {
        serverDetail: true,
        operatingSystem: true,
        interfaces: true,
        ipAddresses: true,
        assetServices: true,
        ports: true,
      },
    });
    expect(asset.source).toBe("import");
    expect(asset.serialNumber).toBe(`${prefix}-serial-1`);
    expect(asset.environmentId).toBeTruthy();
    expect(asset.serverDetail?.formFactor).toBe("2U");
    expect(asset.operatingSystem?.name).toBe("Ubuntu Linux");
    expect(asset.interfaces).toHaveLength(1);
    expect(asset.ipAddresses).toHaveLength(1);
    expect(asset.assetServices).toHaveLength(1);
    expect(asset.ports).toHaveLength(1);
    expect(asset.discoveryIntegrationId).toBe(integrationId);
    expect(asset.staleAt).toBeNull();

    const second = await request
      .post("/api/v1/discovery/jobs")
      .set("authorization", `Bearer ${token}`)
      .send({ integrationId, mode: "full" });
    const secondId = second.body.data.id as string;
    createdJobs.push(secondId);
    await processDiscoveryJob(secondId);

    const secondJob = await prisma.discoveryJob.findUniqueOrThrow({ where: { id: secondId } });
    expect(secondJob.status).toBe("completed");
    expect(secondJob.createdCount).toBe(0);
    expect(secondJob.updatedCount).toBe(0);
    expect(secondJob.skippedCount).toBe(1);
    expect(await prisma.asset.count({ where: { hostname: `${prefix}-host-1.example.com` } })).toBe(1);
  });

  it("previews new records without writing them", async () => {
    const token = await adminToken();
    const integrationId = await createIntegration(token, [
      {
        externalId: `${prefix}-preview-1`,
        hostname: `${prefix}-preview-1.example.com`,
        assetTypeSlug: "virtual_machine",
        fields: { cpuCores: 4, memoryMb: 8192 },
      },
    ]);

    const queued = await request
      .post("/api/v1/discovery/jobs")
      .set("authorization", `Bearer ${token}`)
      .send({ integrationId, mode: "dry_run" });
    const jobId = queued.body.data.id as string;
    createdJobs.push(jobId);
    await processDiscoveryJob(jobId);

    const job = await prisma.discoveryJob.findUniqueOrThrow({
      where: { id: jobId },
      include: { results: true },
    });
    expect(job.status).toBe("completed");
    expect(job.createdCount).toBe(1);
    expect(job.results[0]?.action).toBe("created");
    expect(await prisma.asset.count({ where: { hostname: `${prefix}-preview-1.example.com` } })).toBe(0);
    const previewIntegration = await prisma.integration.findUniqueOrThrow({ where: { id: integrationId } });
    expect(previewIntegration.lastSyncAt).toBeNull();
    expect(previewIntegration.lastTestedAt).toBeTruthy();
  });

  it("preserves manually maintained fields unless overwrite is enabled", async () => {
    const token = await adminToken();
    const assetType = await prisma.assetType.findFirstOrThrow({ where: { slug: "physical_server" } });
    const manual = await request
      .post("/api/v1/assets")
      .set("authorization", `Bearer ${token}`)
      .send({
        hostname: `${prefix}-manual.example.com`,
        assetTypeId: assetType.id,
        model: "Manual Model",
        ownerName: "Manual Owner",
      });
    expect(manual.status).toBe(201);
    const assetId = manual.body.data.id as string;

    const integrationId = await createIntegration(token, [
      {
        externalId: `${prefix}-manual`,
        hostname: `${prefix}-manual.example.com`,
        assetTypeSlug: "physical_server",
        fields: { model: "Discovered Model", ownerName: "Discovered Owner", manufacturer: "Dell" },
      },
    ]);

    const queued = await request
      .post("/api/v1/discovery/jobs")
      .set("authorization", `Bearer ${token}`)
      .send({ integrationId, mode: "full" });
    const jobId = queued.body.data.id as string;
    createdJobs.push(jobId);
    await processDiscoveryJob(jobId);

    const preserved = await prisma.asset.findUniqueOrThrow({ where: { id: assetId } });
    expect(preserved.model).toBe("Manual Model");
    expect(preserved.ownerName).toBe("Manual Owner");
    expect(preserved.manufacturer).toBeNull();

    await prisma.systemSetting.upsert({
      where: { key: "discovery.allowOverwriteManualFields" },
      create: { key: "discovery.allowOverwriteManualFields", value: true },
      update: { value: true },
    });

    const retry = await request
      .post("/api/v1/discovery/jobs")
      .set("authorization", `Bearer ${token}`)
      .send({ integrationId, mode: "full" });
    const retryId = retry.body.data.id as string;
    createdJobs.push(retryId);
    await processDiscoveryJob(retryId);

    const overwritten = await prisma.asset.findUniqueOrThrow({ where: { id: assetId } });
    expect(overwritten.model).toBe("Discovered Model");
    expect(overwritten.manufacturer).toBe("Dell");

    await prisma.systemSetting.deleteMany({ where: { key: "discovery.allowOverwriteManualFields" } });
  });

  it("persists VMware manager, cluster, host, VM, datastore and capacity snapshot", async () => {
    const token = await adminToken();
    const manager = { externalId: `${prefix}-vc`, name: `${prefix}-vcenter`, endpoint: "https://vcenter.example.com", version: "8.0.3" };
    const datacenter = { externalId: `${prefix}-dc`, name: `${prefix}-DC1` };
    const cluster = { externalId: `${prefix}-cluster`, name: `${prefix}-PROD`, datacenterExternalId: datacenter.externalId };
    const integrationId = await createIntegration(token, [
      {
        externalId: manager.externalId,
        hostname: `${prefix}-vcenter.example.com`,
        assetTypeSlug: "vcenter",
        fields: {
          displayName: manager.name,
          manufacturer: "VMware",
          model: "vCenter Server",
          managementIp: "vcenter.example.com",
        },
        vmware: { entity: "vcenter", manager },
      },
      {
        externalId: datacenter.externalId,
        hostname: `${datacenter.name}@${manager.name}`,
        assetTypeSlug: "datacenter",
        fields: { displayName: datacenter.name, manufacturer: "VMware", model: "Datacenter" },
        vmware: { entity: "datacenter", manager, datacenter },
      },
      {
        externalId: cluster.externalId,
        hostname: `${cluster.name}@${datacenter.name}@${manager.name}`,
        assetTypeSlug: "cluster",
        fields: { displayName: cluster.name, manufacturer: "VMware", model: "VMware Cluster" },
        vmware: { entity: "cluster", manager, datacenter, cluster },
      },
      {
        externalId: `${prefix}-esxi`,
        hostname: `${prefix}-esxi.example.com`,
        assetTypeSlug: "hypervisor",
        fields: { displayName: `${prefix}-esxi`, cpuCores: 32, memoryMb: 131072 },
        vmware: {
          entity: "hypervisor",
          manager,
          datacenter,
          cluster,
          hypervisor: {
            externalId: `${prefix}-host`,
            hostname: `${prefix}-esxi.example.com`,
            clusterExternalId: cluster.externalId,
            version: "8.0.3",
            connectionState: "connected",
            cpuCores: 32,
            memoryMb: 131072,
          },
        },
      },
      {
        externalId: `${prefix}-vm`,
        hostname: `${prefix}-vm.example.com`,
        assetTypeSlug: "virtual_machine",
        fields: { displayName: `${prefix}-vm`, cpuCores: 8, memoryMb: 16384 },
        operatingSystem: { name: "Ubuntu Linux", version: "24.04", family: "linux" },
        vmware: {
          entity: "virtual_machine",
          manager,
          datacenter,
          cluster,
          virtualMachine: {
            externalId: `${prefix}-vm`,
            name: `${prefix}-vm`,
            hypervisorExternalId: `${prefix}-host`,
            clusterExternalId: cluster.externalId,
            guestOs: "Ubuntu Linux (64-bit)",
            powerState: "powered_on",
            vcpu: 8,
            memoryMb: 16384,
            biosUuid: `${prefix}-bios`,
            instanceUuid: `${prefix}-instance`,
            datastoreExternalIds: [`${prefix}-datastore`],
          },
        },
      },
      {
        externalId: `${prefix}-datastore`,
        hostname: `${prefix}-DS1@${manager.name}`,
        assetTypeSlug: "datastore",
        fields: {
          displayName: `${prefix}-DS1`,
          manufacturer: "VMware",
          model: "VMFS",
          diskBytes: 1000,
        },
        vmware: {
          entity: "datastore",
          manager,
          datacenter,
          cluster,
          datastore: {
            externalId: `${prefix}-datastore`,
            name: `${prefix}-DS1`,
            type: "VMFS",
            capacityBytes: 1000,
            freeBytes: 400,
          },
        },
      },
    ]);

    const queued = await request
      .post("/api/v1/discovery/jobs")
      .set("authorization", `Bearer ${token}`)
      .send({ integrationId, mode: "full" });
    const jobId = queued.body.data.id as string;
    createdJobs.push(jobId);
    await processDiscoveryJob(jobId);

    const job = await prisma.discoveryJob.findUniqueOrThrow({ where: { id: jobId } });
    expect(job.status).toBe("completed");
    expect(job.createdCount).toBe(6);
    expect(job.updatedCount).toBe(0);
    expect(job.errorCount).toBe(0);

    const summary = await request
      .get(`/api/v1/integrations/${integrationId}/inventory-summary`)
      .set("authorization", `Bearer ${token}`);
    expect(summary.status).toBe(200);
    expect(summary.body.data.vmware).toMatchObject({
      datacenters: 1,
      clusters: 1,
      hypervisors: 1,
      virtualMachines: 1,
      datastores: 1,
    });
    expect(summary.body.data.assets.total).toBeGreaterThanOrEqual(6);
    const summaryTypes = (summary.body.data.assets.byType as Array<{ slug: string }>).map((type) => type.slug);
    expect(summaryTypes).toEqual(expect.arrayContaining(["vcenter", "datacenter", "cluster", "datastore", "hypervisor", "virtual_machine"]));

    const virtualizationManager = await prisma.virtualizationManager.findUniqueOrThrow({
      where: { integrationId },
      include: { datacenters: { include: { clusters: true } }, hypervisors: true, virtualMachines: true, datastores: true },
    });
    expect(virtualizationManager.assetId).toBeTruthy();
    expect(virtualizationManager.datacenters).toHaveLength(1);
    expect(virtualizationManager.datacenters[0]?.assetId).toBeTruthy();
    expect(virtualizationManager.datacenters[0]?.clusters).toHaveLength(1);
    expect(virtualizationManager.datacenters[0]?.clusters[0]?.assetId).toBeTruthy();
    expect(virtualizationManager.hypervisors).toHaveLength(1);
    expect(virtualizationManager.hypervisors[0]?.assetId).toBeTruthy();
    expect(virtualizationManager.virtualMachines).toHaveLength(1);
    expect(virtualizationManager.virtualMachines[0]?.assetId).toBeTruthy();
    expect(virtualizationManager.datastores).toHaveLength(1);
    expect(virtualizationManager.datastores[0]?.assetId).toBeTruthy();
    expect(virtualizationManager.datastores[0]?.capacityBytes).toBe(1000n);
    expect(virtualizationManager.datastores[0]?.freeBytes).toBe(400n);

    const vm = virtualizationManager.virtualMachines[0]!;
    expect(vm.instanceUuid).toBe(`${prefix}-instance`);
    expect(vm.hypervisorId).toBe(virtualizationManager.hypervisors[0]?.id);
    expect(await prisma.vMDataStore.count({ where: { virtualMachineId: vm.id } })).toBe(1);
    expect(await prisma.capacitySnapshot.count({ where: { entityType: "datastore" } })).toBeGreaterThan(0);

    const assetRelationships = await prisma.assetRelationship.findMany({
      where: {
        OR: [
          { sourceAssetId: virtualizationManager.assetId! },
          { targetAssetId: virtualizationManager.assetId! },
          { sourceAsset: { discoveryIntegrationId: integrationId } },
        ],
      },
      select: { type: true },
    });
    expect(assetRelationships.length).toBeGreaterThanOrEqual(7);
    const relationshipTypes = new Set(assetRelationships.map((relationship) => relationship.type));
    for (const type of ["managed_by", "hosted_by", "runs_on", "connected_to", "uses_storage_from"] as const) {
      expect(relationshipTypes.has(type)).toBe(true);
    }

    // Manually assigned classification must survive a subsequent discovery run.
    const vmAssetId = virtualizationManager.virtualMachines[0]!.assetId;
    await prisma.asset.update({
      where: { id: vmAssetId },
      data: { assetCode: `${prefix}-LCS`, assetCategory: "Line of Business" },
    });
    const rerun = await request
      .post("/api/v1/discovery/jobs")
      .set("authorization", `Bearer ${token}`)
      .send({ integrationId, mode: "full" });
    const rerunId = rerun.body.data.id as string;
    createdJobs.push(rerunId);
    await processDiscoveryJob(rerunId);
    const rerunJob = await prisma.discoveryJob.findUniqueOrThrow({ where: { id: rerunId } });
    expect(rerunJob.status).toBe("completed");
    const preserved = await prisma.asset.findUniqueOrThrow({ where: { id: vmAssetId } });
    expect(preserved.assetCode).toBe(`${prefix}-LCS`);
    expect(preserved.assetCategory).toBe("Line of Business");
  });

  it("persists storage systems, pools, volumes, mappings and capacity snapshots", async () => {
    const token = await adminToken();
    const integrationId = await createIntegration(token, [
      {
        externalId: `${prefix}-storage`,
        hostname: `${prefix}-storage.example.com`,
        assetTypeSlug: "storage_system",
        fields: {
          displayName: `${prefix}-PowerStore`,
          manufacturer: "Dell",
          model: "PowerStore 5000T",
          serialNumber: `${prefix}-ps-serial`,
          managementIp: "192.0.2.60",
        },
        storage: {
          externalId: `${prefix}-storage`,
          name: `${prefix}-PowerStore`,
          vendor: "Dell",
          model: "PowerStore 5000T",
          serialNumber: `${prefix}-ps-serial`,
          managementIp: "192.0.2.60",
          firmwareVersion: "4.2.0",
          totalBytes: 1000,
          usedBytes: 400,
          freeBytes: 600,
          healthStatus: "healthy",
          adapter: "powerstore",
          pools: [{ externalId: `${prefix}-pool`, name: `${prefix}-Pool-1`, totalBytes: 1000, usedBytes: 400, freeBytes: 600 }],
          volumes: [
            {
              externalId: `${prefix}-vol`,
              name: `${prefix}-Vol-1`,
              poolName: `${prefix}-Pool-1`,
              capacityBytes: 500,
              usedBytes: 100,
              lunId: "1",
              mappings: [{ hostName: `${prefix}-esxi.example.com`, lunId: "1", protocol: "FC" }],
            },
          ],
        },
      },
    ]);

    const queued = await request
      .post("/api/v1/discovery/jobs")
      .set("authorization", `Bearer ${token}`)
      .send({ integrationId, mode: "full" });
    const jobId = queued.body.data.id as string;
    createdJobs.push(jobId);
    await processDiscoveryJob(jobId);

    const job = await prisma.discoveryJob.findUniqueOrThrow({ where: { id: jobId } });
    expect(job.status).toBe("completed");
    expect(job.createdCount).toBe(1);
    expect(job.errorCount).toBe(0);

    const summary = await request
      .get(`/api/v1/integrations/${integrationId}/inventory-summary`)
      .set("authorization", `Bearer ${token}`);
    expect(summary.status).toBe(200);
    expect(summary.body.data.storage).toMatchObject({ systems: 1, pools: 1, volumes: 1 });

    const system = await prisma.storageSystem.findFirstOrThrow({
      where: { integrationId },
      include: { pools: { include: { volumes: { include: { mappings: true } } } }, asset: true },
    });
    expect(system.adapter).toBe("powerstore");
    expect(system.healthStatus).toBe("healthy");
    expect(system.totalBytes).toBe(1000n);
    expect(system.asset?.hostname).toBe(`${prefix}-storage.example.com`);
    expect(system.pools).toHaveLength(1);
    expect(system.pools[0]?.volumes).toHaveLength(1);
    expect(system.pools[0]?.volumes[0]?.mappings).toHaveLength(1);
    expect(system.pools[0]?.volumes[0]?.mappings[0]?.hostName).toBe(`${prefix}-esxi.example.com`);
    expect(await prisma.capacitySnapshot.count({ where: { entityType: "storage_system", entityId: system.id } })).toBeGreaterThan(0);
    expect(system.pools[0]?.assetId).toBeTruthy();
    expect(system.pools[0]?.volumes[0]?.assetId).toBeTruthy();
    const poolAsset = await prisma.asset.findUniqueOrThrow({ where: { id: system.pools[0]!.assetId! }, include: { assetType: true } });
    const volumeAsset = await prisma.asset.findUniqueOrThrow({
      where: { id: system.pools[0]!.volumes[0]!.assetId! },
      include: { assetType: true },
    });
    expect(poolAsset.assetType.slug).toBe("storage_pool");
    expect(volumeAsset.assetType.slug).toBe("storage_volume");
    expect(poolAsset.hostname).toBe(`${prefix}-PowerStore/${prefix}-Pool-1`);
    expect(volumeAsset.hostname).toBe(`${prefix}-PowerStore/${prefix}-Pool-1/${prefix}-Vol-1`);
    expect(await prisma.assetRelationship.count({
      where: {
        OR: [
          { sourceAssetId: system.assetId! },
          { targetAssetId: system.assetId! },
          { sourceAssetId: poolAsset.id },
          { targetAssetId: poolAsset.id },
        ],
      },
    })).toBeGreaterThanOrEqual(2);
  });

  it("persists network devices, interfaces, VLANs and IP assignments", async () => {
    const token = await adminToken();
    const vlanId = 4001;
    const interfaceName = "GigabitEthernet1/0/1";
    const integrationId = await createIntegration(token, [
      {
        externalId: `${prefix}-switch`,
        hostname: `${prefix}-sw-core-01`,
        assetTypeSlug: "network_switch",
        fields: {
          displayName: `${prefix}-sw-core-01`,
          manufacturer: "Cisco",
          model: "Catalyst 9300",
          serialNumber: `${prefix}-sw-serial`,
          managementIp: "192.0.2.1",
        },
        ipAddresses: [{ address: "192.0.2.10", hostname: `${prefix}-sw-core-01`, interfaceName }],
        network: {
          hostname: `${prefix}-sw-core-01`,
          managementIp: "192.0.2.1",
          vendor: "Cisco",
          model: "Catalyst 9300",
          serialNumber: `${prefix}-sw-serial`,
          firmware: "17.9.4",
          deviceRole: "switch",
          osVersion: "Cisco IOS XE",
          environmentName: "Production",
          interfaces: [
            {
              name: interfaceName,
              macAddress: "aa:bb:cc:dd:ee:02",
              ipAddress: "192.0.2.10",
              vlanId,
              speedMbps: 1000,
              status: "up",
            },
          ],
          vlans: [{ vlanId, name: `${prefix}-USERS` }],
        },
      },
    ]);

    const queued = await request
      .post("/api/v1/discovery/jobs")
      .set("authorization", `Bearer ${token}`)
      .send({ integrationId, mode: "full" });
    const jobId = queued.body.data.id as string;
    createdJobs.push(jobId);
    await processDiscoveryJob(jobId);

    const job = await prisma.discoveryJob.findUniqueOrThrow({ where: { id: jobId } });
    expect(job.status).toBe("completed");
    expect(job.errorCount).toBe(0);

    const summary = await request
      .get(`/api/v1/integrations/${integrationId}/inventory-summary`)
      .set("authorization", `Bearer ${token}`);
    expect(summary.status).toBe(200);
    expect(summary.body.data.network).toMatchObject({ devices: 1, interfaces: 1 });

    const device = await prisma.networkDevice.findFirstOrThrow({
      where: { hostname: `${prefix}-sw-core-01` },
      include: { asset: { include: { interfaces: { include: { vlan: true } }, ipAddresses: true } } },
    });
    expect(device.deviceRole).toBe("switch");
    expect(device.vendor).toBe("Cisco");
    expect(device.asset?.interfaces).toHaveLength(1);
    expect(device.asset?.interfaces[0]?.vlan?.vlanId).toBe(vlanId);
    expect(device.asset?.ipAddresses[0]?.address).toBe("192.0.2.10");
    expect(device.asset?.ipAddresses[0]?.vlanId).toBe(device.asset?.interfaces[0]?.vlanId);
  });

  it("creates, disables and executes a discovery schedule", async () => {
    const token = await adminToken();
    const integrationId = await createIntegration(token, [
      { externalId: `${prefix}-sched`, hostname: `${prefix}-sched.example.com`, assetTypeSlug: "physical_server" },
    ]);

    const created = await request
      .post("/api/v1/discovery/schedules")
      .set("authorization", `Bearer ${token}`)
      .send({ integrationId, cronExpression: "*/5 * * * *", timezone: "UTC" });
    expect(created.status).toBe(201);
    const scheduleId = created.body.data.id as string;
    expect(created.body.data.isEnabled).toBe(true);
    expect(created.body.data.nextRunAt).toBeTruthy();

    await runScheduledDiscovery(scheduleId, integrationId);
    const schedule = await prisma.discoverySchedule.findUniqueOrThrow({ where: { id: scheduleId } });
    expect(schedule.lastRunAt).toBeTruthy();
    const job = await prisma.discoveryJob.findFirst({
      where: { integrationId, status: "completed" },
      orderBy: { createdAt: "desc" },
    });
    expect(job).toBeTruthy();
    expect(await prisma.asset.count({ where: { hostname: `${prefix}-sched.example.com` } })).toBe(1);

    const disabled = await request
      .patch(`/api/v1/discovery/schedules/${scheduleId}`)
      .set("authorization", `Bearer ${token}`)
      .send({ isEnabled: false });
    expect(disabled.status).toBe(200);
    expect(disabled.body.data.isEnabled).toBe(false);
    expect(disabled.body.data.nextRunAt).toBeNull();

    const removed = await request
      .delete(`/api/v1/discovery/schedules/${scheduleId}`)
      .set("authorization", `Bearer ${token}`);
    expect(removed.status).toBe(204);
  });

  it("backfills assets for existing VMware records without a linked asset", async () => {
    const integration = await prisma.integration.create({
      data: {
        name: `${prefix}-backfill-vmware`,
        type: "vmware",
        endpoint: "https://vcenter.example.com",
        config: {},
        isEnabled: true,
      },
    });
    const manager = await prisma.virtualizationManager.create({
      data: {
        name: `${prefix}-backfill-vcenter`,
        endpoint: "https://vcenter.example.com",
        connectionStatus: "connected",
        integrationId: integration.id,
      },
    });
    const datacenter = await prisma.datacenter.create({
      data: { managerId: manager.id, name: `${prefix}-backfill-DC`, moRefId: `${prefix}-backfill-dc` },
    });
    const cluster = await prisma.cluster.create({
      data: { datacenterId: datacenter.id, name: `${prefix}-backfill-CL`, moRefId: `${prefix}-backfill-cl` },
    });
    const datastore = await prisma.datastore.create({
      data: {
        managerId: manager.id,
        clusterId: cluster.id,
        name: `${prefix}-backfill-DS`,
        capacityBytes: 100,
        usedBytes: 40,
        freeBytes: 60,
        usagePercent: 40,
        moRefId: `${prefix}-backfill-ds`,
      },
    });

    await backfillDiscoveryAssets();

    const linkedManager = await prisma.virtualizationManager.findUniqueOrThrow({ where: { id: manager.id } });
    const linkedDatacenter = await prisma.datacenter.findUniqueOrThrow({ where: { id: datacenter.id } });
    const linkedCluster = await prisma.cluster.findUniqueOrThrow({ where: { id: cluster.id } });
    const linkedDatastore = await prisma.datastore.findUniqueOrThrow({ where: { id: datastore.id } });
    expect(linkedManager.assetId).toBeTruthy();
    expect(linkedDatacenter.assetId).toBeTruthy();
    expect(linkedCluster.assetId).toBeTruthy();
    expect(linkedDatastore.assetId).toBeTruthy();
    expect(
      await prisma.asset.count({
        where: {
          id: {
            in: [
              linkedManager.assetId!,
              linkedDatacenter.assetId!,
              linkedCluster.assetId!,
              linkedDatastore.assetId!,
            ],
          },
          discoveryIntegrationId: integration.id,
        },
      }),
    ).toBe(4);
  });

  it("adopts an existing manual vCenter with the same name instead of failing the unique name constraint", async () => {
    const token = await adminToken();
    const managerName = `${prefix}-adopt-vcenter`;
    const manager = await prisma.virtualizationManager.create({
      data: {
        name: managerName,
        endpoint: "https://vcenter.example.com",
        connectionStatus: "unknown",
      },
    });
    const integrationId = await createIntegration(token, [
      {
        externalId: `${prefix}-adopt-vc`,
        hostname: `${prefix}-adopt-vcenter.example.com`,
        assetTypeSlug: "vcenter",
        fields: { displayName: managerName, managementIp: "vcenter.example.com" },
        vmware: {
          entity: "vcenter",
          manager: { externalId: `${prefix}-adopt-vc`, name: managerName, endpoint: "https://vcenter.example.com", version: "8.0.3" },
        },
      },
    ]);

    const queued = await request
      .post("/api/v1/discovery/jobs")
      .set("authorization", `Bearer ${token}`)
      .send({ integrationId, mode: "full" });
    const jobId = queued.body.data.id as string;
    createdJobs.push(jobId);
    await processDiscoveryJob(jobId);

    const job = await prisma.discoveryJob.findUniqueOrThrow({ where: { id: jobId } });
    expect(job.status).toBe("completed");
    expect(job.errorCount).toBe(0);

    const adopted = await prisma.virtualizationManager.findUniqueOrThrow({ where: { id: manager.id } });
    expect(adopted.integrationId).toBe(integrationId);
    expect(adopted.assetId).toBeTruthy();
    expect(await prisma.virtualizationManager.count({ where: { name: managerName, deletedAt: null } })).toBe(1);
  });

  it("cancels a pending job and refuses duplicate active jobs", async () => {
    const token = await adminToken();
    const integrationId = await createIntegration(token, [
      { externalId: `${prefix}-cancel-1`, hostname: `${prefix}-cancel-1.example.com` },
    ]);

    const queued = await request
      .post("/api/v1/discovery/jobs")
      .set("authorization", `Bearer ${token}`)
      .send({ integrationId, mode: "full" });
    expect(queued.status).toBe(202);
    const jobId = queued.body.data.id as string;
    createdJobs.push(jobId);

    const duplicate = await request
      .post("/api/v1/discovery/jobs")
      .set("authorization", `Bearer ${token}`)
      .send({ integrationId, mode: "full" });
    expect(duplicate.status).toBe(409);

    const cancelled = await request
      .post(`/api/v1/discovery/jobs/${jobId}/cancel`)
      .set("authorization", `Bearer ${token}`);
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.data.status).toBe("cancelled");
  });
});
