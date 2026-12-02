import { afterAll, describe, expect, it } from "vitest";
import supertest from "supertest";
import { app, cleanupUsers, login, prisma, createTestUser } from "../helpers";

const request = supertest(app);
const stamp = Date.now();

async function adminToken(): Promise<string> {
  const user = await createTestUser("administrator");
  await login(user);
  return user.token!;
}

afterAll(async () => {
  await prisma.storageSystem.deleteMany({ where: { name: { startsWith: "test-stg-" } } });
  await prisma.networkDevice.deleteMany({ where: { hostname: { startsWith: "test-net-" } } });
  await prisma.asset.deleteMany({
    where: { OR: [{ hostname: { startsWith: "test-stg-" } }, { hostname: { startsWith: "test-net-" } }] },
  });
  await cleanupUsers();
  await prisma.$disconnect();
});

describe("asset-backed module deletion", () => {
  it("archives the linked asset when a storage system is removed", async () => {
    const token = await adminToken();
    const name = `test-stg-${stamp}`;

    const created = await request
      .post("/api/v1/storage/systems")
      .set("authorization", `Bearer ${token}`)
      .send({ name, vendor: "Dell", totalBytes: 1000, usedBytes: 250 });
    expect(created.status).toBe(201);
    const systemId = created.body.data.id as string;
    const assetId = created.body.data.assetId as string;
    expect(assetId).toBeTruthy();

    const assetBefore = await prisma.asset.findUniqueOrThrow({ where: { id: assetId } });
    expect(assetBefore.deletedAt).toBeNull();

    const removed = await request.delete(`/api/v1/storage/systems/${systemId}`).set("authorization", `Bearer ${token}`);
    expect(removed.status).toBe(204);

    // The storage record is hidden and the asset no longer appears in inventory.
    const list = await request.get("/api/v1/storage/systems").set("authorization", `Bearer ${token}`);
    expect((list.body.data as Array<{ id: string }>).some((row) => row.id === systemId)).toBe(false);

    const assetAfter = await prisma.asset.findUniqueOrThrow({ where: { id: assetId } });
    expect(assetAfter.deletedAt).not.toBeNull();
    expect(assetAfter.status).toBe("archived");

    const assets = await request
      .get("/api/v1/assets")
      .query({ q: name })
      .set("authorization", `Bearer ${token}`);
    expect(assets.body.data).toHaveLength(0);
  });

  it("keeps the asset when deleteAsset=false is requested", async () => {
    const token = await adminToken();
    const name = `test-stg-keep-${stamp}`;

    const created = await request
      .post("/api/v1/storage/systems")
      .set("authorization", `Bearer ${token}`)
      .send({ name, vendor: "NetApp" });
    const assetId = created.body.data.assetId as string;

    const removed = await request
      .delete(`/api/v1/storage/systems/${created.body.data.id}?deleteAsset=false`)
      .set("authorization", `Bearer ${token}`);
    expect(removed.status).toBe(204);

    const asset = await prisma.asset.findUniqueOrThrow({ where: { id: assetId } });
    expect(asset.deletedAt).toBeNull();
    expect(asset.status).toBe("active");
  });

  it("reports a duplicate storage name with an actionable message", async () => {
    const token = await adminToken();
    const name = `test-stg-dupe-${stamp}`;

    const first = await request
      .post("/api/v1/storage/systems")
      .set("authorization", `Bearer ${token}`)
      .send({ name, vendor: "Dell" });
    expect(first.status).toBe(201);

    const duplicate = await request
      .post("/api/v1/storage/systems")
      .set("authorization", `Bearer ${token}`)
      .send({ name, vendor: "Dell" });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.message).toContain("already exists");
    expect(duplicate.body.error.message).toContain(name);

    // A rejected create must not leave an extra asset behind.
    const leftovers = await prisma.asset.count({
      where: { hostname: name.toLowerCase().replace(/[^a-z0-9.-]+/g, "-"), deletedAt: null },
    });
    expect(leftovers).toBe(1);
  });

  it("keeps the dashboard storage count aligned with the storage list", async () => {
    const token = await adminToken();
    const list = await request.get("/api/v1/storage/systems").set("authorization", `Bearer ${token}`);
    const dashboard = await request.get("/api/v1/dashboard").set("authorization", `Bearer ${token}`);

    expect(dashboard.body.data.summary.storageSystems).toBe(list.body.meta.total);
    expect(dashboard.body.data.charts.storage.systems.length).toBeLessThanOrEqual(list.body.meta.total);
    expect(dashboard.body.data.summary.networkDevices).toBeTypeOf("number");
  });

  it("allows the name to be reused after removal", async () => {
    const token = await adminToken();
    const name = `test-stg-reuse-${stamp}`;

    const first = await request
      .post("/api/v1/storage/systems")
      .set("authorization", `Bearer ${token}`)
      .send({ name, vendor: "Dell" });
    expect(first.status).toBe(201);

    await request.delete(`/api/v1/storage/systems/${first.body.data.id}`).set("authorization", `Bearer ${token}`);

    const second = await request
      .post("/api/v1/storage/systems")
      .set("authorization", `Bearer ${token}`)
      .send({ name, vendor: "Dell" });
    expect(second.status).toBe(201);
    expect(second.body.data.name).toBe(name);
  });

  it("hides a storage system when its asset is deleted from the assets module", async () => {
    const token = await adminToken();
    const name = `test-stg-assetdel-${stamp}`;

    const created = await request
      .post("/api/v1/storage/systems")
      .set("authorization", `Bearer ${token}`)
      .send({ name, vendor: "Dell" });
    const systemId = created.body.data.id as string;
    const assetId = created.body.data.assetId as string;

    const removed = await request.delete(`/api/v1/assets/${assetId}`).set("authorization", `Bearer ${token}`);
    expect(removed.status).toBe(204);

    const list = await request.get("/api/v1/storage/systems").set("authorization", `Bearer ${token}`);
    expect((list.body.data as Array<{ id: string }>).some((row) => row.id === systemId)).toBe(false);

    const detail = await request.get(`/api/v1/storage/systems/${systemId}`).set("authorization", `Bearer ${token}`);
    expect(detail.status).toBe(404);
  });

  it("cascades asset deletion to network devices", async () => {
    const token = await adminToken();
    const hostname = `test-net-assetdel-${stamp}.example.com`;

    const created = await request
      .post("/api/v1/network/devices")
      .set("authorization", `Bearer ${token}`)
      .send({ hostname, vendor: "Cisco", deviceRole: "switch" });
    const deviceId = created.body.data.id as string;

    await request.delete(`/api/v1/assets/${created.body.data.assetId}`).set("authorization", `Bearer ${token}`);

    const list = await request.get("/api/v1/network/devices").set("authorization", `Bearer ${token}`);
    expect((list.body.data as Array<{ id: string }>).some((row) => row.id === deviceId)).toBe(false);
  });

  it("archives the linked asset when a network device is removed", async () => {
    const token = await adminToken();
    const hostname = `test-net-${stamp}.example.com`;

    const created = await request
      .post("/api/v1/network/devices")
      .set("authorization", `Bearer ${token}`)
      .send({ hostname, vendor: "Cisco", deviceRole: "switch" });
    expect(created.status).toBe(201);
    const assetId = created.body.data.assetId as string;

    const removed = await request
      .delete(`/api/v1/network/devices/${created.body.data.id}`)
      .set("authorization", `Bearer ${token}`);
    expect(removed.status).toBe(204);

    const asset = await prisma.asset.findUniqueOrThrow({ where: { id: assetId } });
    expect(asset.deletedAt).not.toBeNull();
    expect(asset.status).toBe("archived");
  });
});
