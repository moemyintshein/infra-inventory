import { afterAll, describe, expect, it } from "vitest";
import supertest from "supertest";
import { app, cleanupUsers, login, prisma, createTestUser } from "../helpers";

const request = supertest(app);

async function adminToken(): Promise<string> {
  const user = await createTestUser("administrator");
  await login(user);
  return user.token!;
}

async function makeAsset(token: string, hostname: string): Promise<string> {
  const assetType = await prisma.assetType.findFirstOrThrow({ where: { slug: "physical_server" } });
  const response = await request
    .post("/api/v1/assets")
    .set("authorization", `Bearer ${token}`)
    .send({ hostname, assetTypeId: assetType.id });
  return response.body.data.id as string;
}

afterAll(async () => {
  await prisma.assetRelationship.deleteMany({ where: { sourceAsset: { hostname: { startsWith: "test-rel-" } } } });
  await prisma.asset.deleteMany({ where: { hostname: { startsWith: "test-rel-" } } });
  await cleanupUsers();
  await prisma.$disconnect();
});

describe("CMDB relationships", () => {
  it("creates relationships and prevents self-links and duplicates", async () => {
    const token = await adminToken();
    const first = await makeAsset(token, "test-rel-a.example.com");
    const second = await makeAsset(token, "test-rel-b.example.com");

    const created = await request
      .post("/api/v1/relationships")
      .set("authorization", `Bearer ${token}`)
      .send({ sourceAssetId: first, targetAssetId: second, type: "runs_on", verified: true });
    expect(created.status).toBe(201);

    const duplicate = await request
      .post("/api/v1/relationships")
      .set("authorization", `Bearer ${token}`)
      .send({ sourceAssetId: first, targetAssetId: second, type: "runs_on" });
    expect(duplicate.status).toBe(409);

    const selfLink = await request
      .post("/api/v1/relationships")
      .set("authorization", `Bearer ${token}`)
      .send({ sourceAssetId: first, targetAssetId: first, type: "runs_on" });
    expect(selfLink.status).toBe(422);
  });

  it("builds topology and impact analysis", async () => {
    const token = await adminToken();
    const host = await makeAsset(token, "test-rel-host.example.com");
    const vm = await makeAsset(token, "test-rel-vm.example.com");
    const storage = await makeAsset(token, "test-rel-storage.example.com");

    await request
      .post("/api/v1/relationships")
      .set("authorization", `Bearer ${token}`)
      .send({ sourceAssetId: vm, targetAssetId: host, type: "runs_on" });
    await request
      .post("/api/v1/relationships")
      .set("authorization", `Bearer ${token}`)
      .send({ sourceAssetId: host, targetAssetId: storage, type: "uses_storage_from" });

    const topology = await request
      .get("/api/v1/relationships/topology")
      .query({ rootAssetId: vm, depth: 3 })
      .set("authorization", `Bearer ${token}`);
    expect(topology.status).toBe(200);
    expect(topology.body.data.nodes.length).toBeGreaterThanOrEqual(3);
    expect(topology.body.data.edges.length).toBe(2);

    const impact = await request
      .get(`/api/v1/relationships/impact/${host}`)
      .query({ direction: "both", depth: 2 })
      .set("authorization", `Bearer ${token}`);
    expect(impact.status).toBe(200);
    const relatedIds = (impact.body.data.assets as Array<{ id: string }>).map((asset) => asset.id);
    expect(relatedIds).toContain(vm);
    expect(relatedIds).toContain(storage);
  });

  it("rejects relationships with unknown assets", async () => {
    const token = await adminToken();
    const first = await makeAsset(token, "test-rel-unknown.example.com");
    const response = await request
      .post("/api/v1/relationships")
      .set("authorization", `Bearer ${token}`)
      .send({
        sourceAssetId: first,
        targetAssetId: "00000000-0000-7000-8000-000000000000",
        type: "depends_on",
      });
    expect(response.status).toBe(400);
  });
});
