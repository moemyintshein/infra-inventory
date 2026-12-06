import { afterAll, describe, expect, it } from "vitest";
import supertest from "supertest";
import { app, cleanupUsers, createTestUser, login, prisma } from "../helpers";

const request = supertest(app);
const prefix = `test-retention-${Date.now()}`;

async function adminToken(): Promise<string> {
  const user = await createTestUser("administrator");
  await login(user);
  return user.token!;
}

async function viewerToken(): Promise<string> {
  const user = await createTestUser("viewer");
  await login(user);
  return user.token!;
}

async function createAsset(input: {
  hostname: string;
  deletedAt?: Date | null;
  archivedAt?: Date | null;
  status?: "active" | "archived";
}) {
  const assetType = await prisma.assetType.findFirstOrThrow({ where: { slug: "physical_server" } });
  return prisma.asset.create({
    data: {
      hostname: input.hostname,
      assetTypeId: assetType.id,
      status: input.status ?? (input.deletedAt || input.archivedAt ? "archived" : "active"),
      deletedAt: input.deletedAt ?? null,
      archivedAt: input.archivedAt ?? null,
      assetTag: input.hostname,
    },
  });
}

afterAll(async () => {
  await prisma.asset.deleteMany({ where: { hostname: { startsWith: prefix } } });
  await cleanupUsers();
  await prisma.$disconnect();
});

describe("retention preview and purge", () => {
  it("previews eligible soft-deleted and archived assets separately", async () => {
    const token = await adminToken();
    const old = new Date(Date.now() - 400 * 86_400_000);
    const deleted = await createAsset({ hostname: `${prefix}-deleted.example.com`, deletedAt: old, archivedAt: old });
    const archived = await createAsset({ hostname: `${prefix}-archived.example.com`, archivedAt: old });

    const withoutArchived = await request
      .get("/api/v1/retention/preview")
      .set("authorization", `Bearer ${token}`);
    expect(withoutArchived.status).toBe(200);
    const deletedIds = withoutArchived.body.data.sample.map((asset: { id: string }) => asset.id);
    expect(deletedIds).toContain(deleted.id);
    expect(deletedIds).not.toContain(archived.id);

    const withArchived = await request
      .get("/api/v1/retention/preview?includeArchived=true")
      .set("authorization", `Bearer ${token}`);
    expect(withArchived.status).toBe(200);
    const allIds = withArchived.body.data.sample.map((asset: { id: string }) => asset.id);
    expect(allIds).toContain(deleted.id);
    expect(allIds).toContain(archived.id);
  });

  it("does not purge archived assets without explicit inclusion", async () => {
    const token = await adminToken();
    const old = new Date(Date.now() - 400 * 86_400_000);
    const archived = await createAsset({ hostname: `${prefix}-keep-archived.example.com`, archivedAt: old });

    const response = await request
      .post("/api/v1/retention/purge")
      .set("authorization", `Bearer ${token}`)
      .send({ dryRun: false, includeArchived: false, confirm: "PURGE" });

    expect(response.status).toBe(200);
    expect(response.body.data.purged).toBeGreaterThanOrEqual(0);
    expect(await prisma.asset.findUnique({ where: { id: archived.id } })).not.toBeNull();
  });

  it("requires typed confirmation for a real purge", async () => {
    const token = await adminToken();
    const response = await request
      .post("/api/v1/retention/purge")
      .set("authorization", `Bearer ${token}`)
      .send({ dryRun: false, includeArchived: false, confirm: "nope" });

    expect(response.status).toBe(400);
  });

  it("dry-runs without deleting and permanently purges with confirmation", async () => {
    const token = await adminToken();
    const old = new Date(Date.now() - 400 * 86_400_000);
    const asset = await createAsset({
      hostname: `${prefix}-purge.example.com`,
      deletedAt: old,
      archivedAt: old,
    });

    const dryRun = await request
      .post("/api/v1/retention/purge")
      .set("authorization", `Bearer ${token}`)
      .send({ dryRun: true, includeArchived: false });
    expect(dryRun.status).toBe(200);
    expect(dryRun.body.data.dryRun).toBe(true);
    expect(await prisma.asset.findUnique({ where: { id: asset.id } })).not.toBeNull();

    const purge = await request
      .post("/api/v1/retention/purge")
      .set("authorization", `Bearer ${token}`)
      .send({ dryRun: false, includeArchived: false, confirm: "PURGE" });
    expect(purge.status).toBe(200);
    expect(purge.body.data.purged).toBeGreaterThanOrEqual(1);
    expect(await prisma.asset.findUnique({ where: { id: asset.id } })).toBeNull();

    const audit = await prisma.auditLog.findFirst({
      where: { action: "asset.purged", entityId: asset.id },
    });
    expect(audit).not.toBeNull();
  });

  it("denies retention access to viewers", async () => {
    const token = await viewerToken();
    const preview = await request.get("/api/v1/retention/preview").set("authorization", `Bearer ${token}`);
    expect(preview.status).toBe(403);

    const purge = await request
      .post("/api/v1/retention/purge")
      .set("authorization", `Bearer ${token}`)
      .send({ dryRun: true });
    expect(purge.status).toBe(403);
  });
});
