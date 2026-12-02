import { afterAll, describe, expect, it } from "vitest";
import supertest from "supertest";
import { app, cleanupUsers, login, prisma, createTestUser } from "../helpers";

const request = supertest(app);

async function adminToken(): Promise<string> {
  const user = await createTestUser("administrator");
  await login(user);
  return user.token!;
}

async function referenceIds() {
  const [assetType, environment] = await Promise.all([
    prisma.assetType.findFirstOrThrow({ where: { slug: "physical_server" } }),
    prisma.environment.findFirstOrThrow({ where: { slug: "staging" } }),
  ]);
  return { assetTypeId: assetType.id, environmentId: environment.id };
}

afterAll(async () => {
  await prisma.assetRelationship.deleteMany({ where: { sourceAsset: { hostname: { startsWith: "test-" } } } });
  await prisma.asset.deleteMany({ where: { hostname: { startsWith: "test-" } } });
  await cleanupUsers();
  await prisma.$disconnect();
});

describe("asset CRUD", () => {
  it("creates, reads, updates and archives an asset", async () => {
    const token = await adminToken();
    const { assetTypeId, environmentId } = await referenceIds();

    const created = await request
      .post("/api/v1/assets")
      .set("authorization", `Bearer ${token}`)
      .send({
        hostname: "test-srv-01.example.com",
        displayName: "Test Server 01",
        assetTypeId,
        environmentId,
        assetTag: "TEST-TAG-01",
        serialNumber: "TEST-SERIAL-01",
        primaryIp: "10.99.0.10",
        cpuCores: 16,
        memoryMb: 32768,
      });

    expect(created.status).toBe(201);
    const assetId = created.body.data.id as string;
    expect(created.body.data.hostname).toBe("test-srv-01.example.com");
    expect(created.body.data.assetTag).toBe("TEST-TAG-01");

    const fetched = await request.get(`/api/v1/assets/${assetId}`).set("authorization", `Bearer ${token}`);
    expect(fetched.status).toBe(200);
    expect(fetched.body.data.displayName).toBe("Test Server 01");
    expect(fetched.body.data.interfaces).toEqual([]);

    const updated = await request
      .patch(`/api/v1/assets/${assetId}`)
      .set("authorization", `Bearer ${token}`)
      .send({ displayName: "Test Server 01 (updated)", status: "maintenance" });
    expect(updated.status).toBe(200);
    expect(updated.body.data.status).toBe("maintenance");

    const archived = await request
      .post(`/api/v1/assets/${assetId}/archive`)
      .set("authorization", `Bearer ${token}`)
      .send({ reason: "decommission test" });
    expect(archived.status).toBe(200);
    expect(archived.body.data.status).toBe("archived");

    const restored = await request
      .post(`/api/v1/assets/${assetId}/restore`)
      .set("authorization", `Bearer ${token}`)
      .send({});
    expect(restored.body.data.status).toBe("active");
  });

  it("stores and searches asset code and category", async () => {
    const token = await adminToken();
    const { assetTypeId } = await referenceIds();
    const code = `LCS-${Date.now()}`;
    const hostname = `test-lcs-${Date.now()}.example.com`;

    const created = await request
      .post("/api/v1/assets")
      .set("authorization", `Bearer ${token}`)
      .send({ hostname, assetTypeId, assetCode: code, assetCategory: "Line of Business" });

    expect(created.status).toBe(201);
    const assetId = created.body.data.id as string;
    expect(created.body.data.assetCode).toBe(code);
    expect(created.body.data.assetCategory).toBe("Line of Business");

    const byCode = await request
      .get(`/api/v1/assets?q=${encodeURIComponent(code)}`)
      .set("authorization", `Bearer ${token}`);
    expect(byCode.status).toBe(200);
    expect((byCode.body.data as Array<{ id: string }>).some((asset) => asset.id === assetId)).toBe(true);

    const byCategory = await request
      .get(`/api/v1/assets?q=${encodeURIComponent("Line of Business")}`)
      .set("authorization", `Bearer ${token}`);
    expect(byCategory.status).toBe(200);
    expect((byCategory.body.data as Array<{ id: string }>).some((asset) => asset.id === assetId)).toBe(true);

    const cleared = await request
      .patch(`/api/v1/assets/${assetId}`)
      .set("authorization", `Bearer ${token}`)
      .send({ assetCode: "", assetCategory: "" });
    expect(cleared.status).toBe(200);
    expect(cleared.body.data.assetCode).toBeNull();
    expect(cleared.body.data.assetCategory).toBeNull();
  });

  it("prevents duplicate assets using configured identifiers", async () => {
    const token = await adminToken();
    const { assetTypeId } = await referenceIds();

    const first = await request
      .post("/api/v1/assets")
      .set("authorization", `Bearer ${token}`)
      .send({ hostname: "test-dup-01.example.com", assetTypeId, assetTag: "TEST-DUP-TAG" });
    expect(first.status).toBe(201);

    const duplicate = await request
      .post("/api/v1/assets")
      .set("authorization", `Bearer ${token}`)
      .send({ hostname: "test-dup-02.example.com", assetTypeId, assetTag: "TEST-DUP-TAG" });

    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe("CONFLICT");
    expect(duplicate.body.error.details.existingAssetId).toBe(first.body.data.id);
  });

  it("validates required fields and IP addresses", async () => {
    const token = await adminToken();
    const response = await request
      .post("/api/v1/assets")
      .set("authorization", `Bearer ${token}`)
      .send({ hostname: "test-invalid.example.com", assetTypeId: "not-a-uuid", primaryIp: "999.1.1.1" });

    expect(response.status).toBe(422);
    expect(response.body.error.details.issues.length).toBeGreaterThan(0);
  });

  it("supports bulk archive and records audit entries", async () => {
    const token = await adminToken();
    const { assetTypeId } = await referenceIds();

    const created = await request
      .post("/api/v1/assets")
      .set("authorization", `Bearer ${token}`)
      .send({ hostname: "test-bulk-01.example.com", assetTypeId, assetTag: "TEST-BULK-01" });
    const id = created.body.data.id as string;

    const bulk = await request
      .post("/api/v1/assets/bulk")
      .set("authorization", `Bearer ${token}`)
      .send({ ids: [id], action: "archive" });
    expect(bulk.status).toBe(200);
    expect(bulk.body.data.affected).toBe(1);

    const audit = await request
      .get(`/api/v1/assets/${id}/audit`)
      .set("authorization", `Bearer ${token}`);
    expect(audit.status).toBe(200);
    expect(audit.body.data.some((entry: { action: string }) => entry.action === "asset.created")).toBe(true);
  });

  it("soft-deletes assets and hides them from listings", async () => {
    const token = await adminToken();
    const { assetTypeId } = await referenceIds();

    const created = await request
      .post("/api/v1/assets")
      .set("authorization", `Bearer ${token}`)
      .send({ hostname: "test-delete-01.example.com", assetTypeId, assetTag: "TEST-DEL-01" });
    const id = created.body.data.id as string;

    const removed = await request.delete(`/api/v1/assets/${id}`).set("authorization", `Bearer ${token}`);
    expect(removed.status).toBe(204);

    const fetched = await request.get(`/api/v1/assets/${id}`).set("authorization", `Bearer ${token}`);
    expect(fetched.status).toBe(404);

    const list = await request
      .get("/api/v1/assets")
      .query({ q: "test-delete-01" })
      .set("authorization", `Bearer ${token}`);
    expect(list.body.data).toHaveLength(0);
  });
});
