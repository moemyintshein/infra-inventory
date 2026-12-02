import { afterAll, describe, expect, it } from "vitest";
import supertest from "supertest";
import { app, cleanupUsers, login, prisma, createTestUser } from "../helpers";

const request = supertest(app);
const stamp = Date.now();

async function tokenFor(role: "administrator" | "viewer"): Promise<string> {
  const user = await createTestUser(role);
  await login(user);
  return user.token!;
}

function unique(label: string): string {
  return `test-vmw-${label}-${stamp}`;
}

afterAll(async () => {
  await prisma.vMDataStore.deleteMany({ where: { virtualMachine: { asset: { hostname: { startsWith: "test-vmw-" } } } } });
  await prisma.virtualMachine.deleteMany({ where: { asset: { hostname: { startsWith: "test-vmw-" } } } });
  await prisma.hypervisor.deleteMany({ where: { asset: { hostname: { startsWith: "test-vmw-" } } } });
  await prisma.datastore.deleteMany({ where: { name: { startsWith: "test-vmw-" } } });
  await prisma.cluster.deleteMany({ where: { name: { startsWith: "test-vmw-" } } });
  await prisma.datacenter.deleteMany({ where: { name: { startsWith: "test-vmw-" } } });
  await prisma.virtualizationManager.deleteMany({ where: { name: { startsWith: "test-vmw-" } } });
  await prisma.asset.deleteMany({ where: { hostname: { startsWith: "test-vmw-" } } });
  await prisma.capacitySnapshot.deleteMany({ where: { entityType: "datastore" } });
  await cleanupUsers();
  await prisma.$disconnect();
});

describe("VMware manual inventory", () => {
  it("forbids a viewer from creating VMware records", async () => {
    const token = await tokenFor("viewer");
    const response = await request
      .post("/api/v1/vmware/managers")
      .set("authorization", `Bearer ${token}`)
      .send({ name: unique("forbidden"), endpoint: "https://vcenter.example.com" });

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe("FORBIDDEN");
  });

  it("creates the full vCenter → datacenter → cluster → host → VM → datastore chain", async () => {
    const token = await tokenFor("administrator");

    const manager = await request
      .post("/api/v1/vmware/managers")
      .set("authorization", `Bearer ${token}`)
      .send({ name: unique("vcenter"), endpoint: `https://vcenter-${stamp}.example.com`, version: "8.0.3" });
    expect(manager.status).toBe(201);
    const managerId = manager.body.data.id as string;

    const datacenter = await request
      .post("/api/v1/vmware/datacenters")
      .set("authorization", `Bearer ${token}`)
      .send({ managerId, name: unique("dc"), moRefId: `datacenter-${stamp}` });
    expect(datacenter.status).toBe(201);
    const datacenterId = datacenter.body.data.id as string;

    const cluster = await request
      .post("/api/v1/vmware/clusters")
      .set("authorization", `Bearer ${token}`)
      .send({
        datacenterId,
        name: unique("cluster"),
        moRefId: `domain-c-${stamp}`,
        haEnabled: true,
        drsEnabled: true,
        cpuCores: 128,
        memoryMb: 1_048_576,
      });
    expect(cluster.status).toBe(201);
    expect(cluster.body.data.haEnabled).toBe(true);
    const clusterId = cluster.body.data.id as string;

    const hostHostname = `${unique("host")}.example.com`;
    const host = await request
      .post("/api/v1/vmware/hosts")
      .set("authorization", `Bearer ${token}`)
      .send({
        hostname: hostHostname,
        displayName: "Test ESXi Host",
        managerId,
        clusterId,
        version: "8.0.3",
        buildNumber: "24022510",
        cpuCores: 64,
        memoryMb: 524_288,
        moRefId: `host-${stamp}`,
      });
    expect(host.status).toBe(201);
    const hostId = host.body.data.id as string;
    const hostAssetId = host.body.data.assetId as string;

    // The host asset was created automatically with the hypervisor category.
    const hostAsset = await prisma.asset.findUniqueOrThrow({
      where: { id: hostAssetId },
      include: { assetType: true },
    });
    expect(hostAsset.hostname).toBe(hostHostname);
    expect(hostAsset.assetType.category).toBe("hypervisor");

    const datastore = await request
      .post("/api/v1/vmware/datastores")
      .set("authorization", `Bearer ${token}`)
      .send({
        name: `${unique("ds")}-01`,
        clusterId,
        managerId,
        type: "VMFS",
        capacityBytes: 1000,
        usedBytes: 250,
        moRefId: `datastore-${stamp}`,
      });
    expect(datastore.status).toBe(201);
    expect(datastore.body.data.freeBytes).toBe("750");
    expect(datastore.body.data.usagePercent).toBe(25);
    const datastoreId = datastore.body.data.id as string;

    const vmHostname = `${unique("vm")}.example.com`;
    const vm = await request
      .post("/api/v1/vmware/virtual-machines")
      .set("authorization", `Bearer ${token}`)
      .send({
        hostname: vmHostname,
        displayName: "Test VM",
        managerId,
        clusterId,
        hypervisorId: hostId,
        guestOs: "Ubuntu Linux (64-bit)",
        powerState: "powered_on",
        vcpu: 4,
        memoryMb: 8192,
        provisionedDiskBytes: 200 * 1024 ** 3,
        biosUuid: `bios-${stamp}`,
        instanceUuid: `instance-${stamp}`,
        moRefId: `vm-${stamp}`,
        datastoreIds: [datastoreId],
      });
    expect(vm.status).toBe(201);
    expect(vm.body.data.assetId).toBeTruthy();
    expect(vm.body.data.datastores).toHaveLength(1);
    const vmId = vm.body.data.id as string;

    const vmAsset = await prisma.asset.findUniqueOrThrow({
      where: { id: vm.body.data.assetId },
      include: { assetType: true },
    });
    expect(vmAsset.assetType.category).toBe("virtual_machine");

    // Denormalised counters are recomputed inside the transaction.
    const hostAfter = await request.get("/api/v1/vmware/hosts").set("authorization", `Bearer ${token}`);
    const hostRow = (hostAfter.body.data as Array<{ id: string; vmCount: number }>).find((row) => row.id === hostId);
    expect(hostRow?.vmCount).toBe(1);

    const clusterAfter = await request.get("/api/v1/vmware/clusters").set("authorization", `Bearer ${token}`);
    const clusterRow = (clusterAfter.body.data as Array<{ id: string; hostCount: number }>).find((row) => row.id === clusterId);
    expect(clusterRow?.hostCount).toBe(1);

    // A partial PATCH must not reset fields that carry schema defaults.
    const patched = await request
      .patch(`/api/v1/vmware/virtual-machines/${vmId}`)
      .set("authorization", `Bearer ${token}`)
      .send({ powerState: "powered_off" });
    expect(patched.status).toBe(200);
    expect(patched.body.data.powerState).toBe("powered_off");
    expect(patched.body.data.datastores).toHaveLength(1);
    expect(patched.body.data.guestOs).toBe("Ubuntu Linux (64-bit)");

    // Deletion guard: a host with VMs cannot be removed.
    const blocked = await request.delete(`/api/v1/vmware/hosts/${hostId}`).set("authorization", `Bearer ${token}`);
    expect(blocked.status).toBe(409);

    const vmDeleted = await request.delete(`/api/v1/vmware/virtual-machines/${vmId}`).set("authorization", `Bearer ${token}`);
    expect(vmDeleted.status).toBe(204);

    // The asset is retained unless explicitly requested.
    const retained = await prisma.asset.findUniqueOrThrow({ where: { id: vmAsset.id } });
    expect(retained.deletedAt).toBeNull();

    const hostDeleted = await request
      .delete(`/api/v1/vmware/hosts/${hostId}?deleteAsset=true`)
      .set("authorization", `Bearer ${token}`);
    expect(hostDeleted.status).toBe(204);

    const assetAfterDelete = await prisma.asset.findUniqueOrThrow({ where: { id: hostAssetId } });
    expect(assetAfterDelete.deletedAt).not.toBeNull();

    const datastoreDeleted = await request
      .delete(`/api/v1/vmware/datastores/${datastoreId}`)
      .set("authorization", `Bearer ${token}`);
    expect(datastoreDeleted.status).toBe(204);
  });

  it("stores, updates and searches code and category on the linked VM asset", async () => {
    const token = await tokenFor("administrator");
    const code = `LCS-${stamp}`;
    const vmHostname = `${unique("classify")}.example.com`;

    const created = await request
      .post("/api/v1/vmware/virtual-machines")
      .set("authorization", `Bearer ${token}`)
      .send({
        hostname: vmHostname,
        assetCode: code,
        assetCategory: "Line of Business",
      });
    expect(created.status).toBe(201);
    const vmId = created.body.data.id as string;
    const assetId = created.body.data.assetId as string;

    const asset = await prisma.asset.findUniqueOrThrow({ where: { id: assetId } });
    expect(asset.assetCode).toBe(code);
    expect(asset.assetCategory).toBe("Line of Business");

    const byCode = await request
      .get(`/api/v1/vmware/virtual-machines?q=${encodeURIComponent(code)}`)
      .set("authorization", `Bearer ${token}`);
    expect(byCode.status).toBe(200);
    expect((byCode.body.data as Array<{ id: string }>).some((row) => row.id === vmId)).toBe(true);

    const byCategory = await request
      .get(`/api/v1/vmware/virtual-machines?q=${encodeURIComponent("Line of Business")}`)
      .set("authorization", `Bearer ${token}`);
    expect(byCategory.status).toBe(200);
    expect((byCategory.body.data as Array<{ id: string }>).some((row) => row.id === vmId)).toBe(true);

    // Updating classification without changing the hostname must touch the asset.
    const patched = await request
      .patch(`/api/v1/vmware/virtual-machines/${vmId}`)
      .set("authorization", `Bearer ${token}`)
      .send({ assetCode: `${code}-NEW`, assetCategory: "Core" });
    expect(patched.status).toBe(200);

    const updated = await prisma.asset.findUniqueOrThrow({ where: { id: assetId } });
    expect(updated.assetCode).toBe(`${code}-NEW`);
    expect(updated.assetCategory).toBe("Core");

    const cleared = await request
      .patch(`/api/v1/vmware/virtual-machines/${vmId}`)
      .set("authorization", `Bearer ${token}`)
      .send({ assetCode: "", assetCategory: "" });
    expect(cleared.status).toBe(200);
    const afterClear = await prisma.asset.findUniqueOrThrow({ where: { id: assetId } });
    expect(afterClear.assetCode).toBeNull();
    expect(afterClear.assetCategory).toBeNull();
  });

  it("links an existing asset instead of creating a duplicate", async () => {
    const token = await tokenFor("administrator");
    const assetType = await prisma.assetType.findFirstOrThrow({ where: { slug: "virtual_machine" } });
    const hostname = `${unique("existing-vm")}.example.com`;

    const asset = await prisma.asset.create({
      data: { hostname, assetTypeId: assetType.id, status: "active", source: "manual" },
    });

    const response = await request
      .post("/api/v1/vmware/virtual-machines")
      .set("authorization", `Bearer ${token}`)
      .send({ assetId: asset.id, powerState: "powered_on", vcpu: 2 });

    expect(response.status).toBe(201);
    expect(response.body.data.assetId).toBe(asset.id);

    // The same asset cannot be linked twice.
    const duplicate = await request
      .post("/api/v1/vmware/virtual-machines")
      .set("authorization", `Bearer ${token}`)
      .send({ assetId: asset.id });
    expect(duplicate.status).toBe(409);

    await request.delete(`/api/v1/vmware/virtual-machines/${response.body.data.id}`).set("authorization", `Bearer ${token}`);
  });

  it("rejects an asset of the wrong category", async () => {
    const token = await tokenFor("administrator");
    const assetType = await prisma.assetType.findFirstOrThrow({ where: { slug: "physical_server" } });
    const asset = await prisma.asset.create({
      data: { hostname: `${unique("wrong-type")}.example.com`, assetTypeId: assetType.id, status: "active", source: "manual" },
    });

    const response = await request
      .post("/api/v1/vmware/hosts")
      .set("authorization", `Bearer ${token}`)
      .send({ assetId: asset.id, version: "8.0.3" });

    expect(response.status).toBe(400);
    expect(response.body.error.message).toContain("hypervisor");
  });

  it("rejects duplicate vCenter names but allows another endpoint", async () => {
    const token = await tokenFor("administrator");
    const name = unique("duplicate");

    const first = await request
      .post("/api/v1/vmware/managers")
      .set("authorization", `Bearer ${token}`)
      .send({ name, endpoint: `https://first-${stamp}.example.com` });
    expect(first.status).toBe(201);

    const duplicate = await request
      .post("/api/v1/vmware/managers")
      .set("authorization", `Bearer ${token}`)
      .send({ name, endpoint: `https://second-${stamp}.example.com` });
    expect(duplicate.status).toBe(409);

    const removed = await request
      .delete(`/api/v1/vmware/managers/${first.body.data.id}`)
      .set("authorization", `Bearer ${token}`);
    expect(removed.status).toBe(204);
  });

  it("lists hypervisor and VM assets that have no VMware detail yet", async () => {
    const token = await tokenFor("administrator");
    const assetType = await prisma.assetType.findFirstOrThrow({ where: { slug: "hypervisor" } });
    const hostname = `${unique("unlinked")}.example.com`;
    await prisma.asset.create({
      data: { hostname, assetTypeId: assetType.id, status: "active", source: "manual" },
    });

    const response = await request.get("/api/v1/vmware/unlinked-assets").set("authorization", `Bearer ${token}`);
    expect(response.status).toBe(200);
    expect((response.body.data as Array<{ hostname: string }>).some((asset) => asset.hostname === hostname)).toBe(true);
  });
});
