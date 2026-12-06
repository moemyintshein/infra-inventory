import fs from "node:fs";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import supertest from "supertest";
import { app, cleanupUsers, createTestUser, login, prisma } from "../helpers";

const request = supertest(app);
const prefix = `test-lifecycle-${Date.now()}`;
const uploadedFiles: string[] = [];

async function tokenFor(role: string): Promise<string> {
  const user = await createTestUser(role);
  await login(user);
  return user.token!;
}

async function createAsset(hostname: string, extra: Record<string, unknown> = {}) {
  const assetType = await prisma.assetType.findFirstOrThrow({ where: { slug: "physical_server" } });
  return prisma.asset.create({
    data: {
      hostname,
      assetTypeId: assetType.id,
      status: "active",
      ...extra,
    },
  });
}

afterAll(async () => {
  await prisma.asset.deleteMany({ where: { hostname: { startsWith: prefix } } });
  await cleanupUsers();
  for (const file of uploadedFiles) {
    fs.rmSync(file, { force: true });
  }
  await prisma.$disconnect();
});

describe("asset lifecycle and commercial metadata", () => {
  it("stores purchase, warranty, support and licence fields", async () => {
    const token = await tokenFor("administrator");
    const assetType = await prisma.assetType.findFirstOrThrow({ where: { slug: "physical_server" } });
    const created = await request
      .post("/api/v1/assets")
      .set("authorization", `Bearer ${token}`)
      .send({
        hostname: `${prefix}-commercial.example.com`,
        assetTypeId: assetType.id,
        vendor: "Dell Technologies",
        purchaseDate: "2025-01-15",
        purchasePrice: 12500.5,
        currency: "usd",
        purchaseOrder: "PO-2025-0042",
        costCenter: "CC-1100",
        warrantyStart: "2025-01-15",
        warrantyEnd: "2028-01-14",
        supportContract: "ProSupport Plus",
        supportExpiry: "2028-01-14",
        licenseType: "Windows Server Datacenter",
        licenseExpiry: "2028-06-30",
        endOfLife: "2032-01-01",
      });
    expect(created.status).toBe(201);
    const asset = created.body.data as {
      id: string;
      vendor: string;
      currency: string;
      purchasePrice: string;
      warrantyEnd: string;
    };
    expect(asset.vendor).toBe("Dell Technologies");
    expect(asset.currency).toBe("USD");
    expect(Number(asset.purchasePrice)).toBeCloseTo(12500.5);
    expect(asset.warrantyEnd.slice(0, 10)).toBe("2028-01-14");

    const updated = await request
      .patch(`/api/v1/assets/${asset.id}`)
      .set("authorization", `Bearer ${token}`)
      .send({ warrantyEnd: "2029-01-14", purchasePrice: null });
    expect(updated.status).toBe(200);
    expect(updated.body.data.warrantyEnd.slice(0, 10)).toBe("2029-01-14");
    expect(updated.body.data.purchasePrice).toBeNull();

    const viewer = await tokenFor("viewer");
    const denied = await request
      .patch(`/api/v1/assets/${asset.id}`)
      .set("authorization", `Bearer ${viewer}`)
      .send({ vendor: "Other" });
    expect(denied.status).toBe(403);

    const invalid = await request
      .patch(`/api/v1/assets/${asset.id}`)
      .set("authorization", `Bearer ${token}`)
      .send({ warrantyEnd: "not-a-date" });
    expect(invalid.status).toBe(422);
  });
});

describe("asset attachments", () => {
  it("uploads, lists, downloads and deletes a file", async () => {
    const token = await tokenFor("administrator");
    const asset = await createAsset(`${prefix}-attachments.example.com`);

    const uploaded = await request
      .post(`/api/v1/assets/${asset.id}/attachments`)
      .set("authorization", `Bearer ${token}`)
      .attach("file", Buffer.from("purchase invoice"), { filename: "invoice.txt", contentType: "text/plain" });
    expect(uploaded.status).toBe(201);
    const attachment = uploaded.body.data as { id: string; filename: string; sizeBytes: number };
    expect(attachment.filename).toBe("invoice.txt");
    expect(attachment.sizeBytes).toBeGreaterThan(0);

    const listed = await request
      .get(`/api/v1/assets/${asset.id}/attachments`)
      .set("authorization", `Bearer ${token}`);
    expect(listed.status).toBe(200);
    expect(listed.body.data).toHaveLength(1);

    const download = await request
      .get(`/api/v1/assets/${asset.id}/attachments/${attachment.id}/download`)
      .set("authorization", `Bearer ${token}`);
    expect(download.status).toBe(200);
    expect(download.text).toBe("purchase invoice");

    const stored = await prisma.assetAttachment.findUniqueOrThrow({ where: { id: attachment.id } });
    uploadedFiles.push(path.resolve(process.cwd(), "uploads-test", stored.storagePath));

    const removed = await request
      .delete(`/api/v1/assets/${asset.id}/attachments/${attachment.id}`)
      .set("authorization", `Bearer ${token}`);
    expect(removed.status).toBe(204);

    const after = await request
      .get(`/api/v1/assets/${asset.id}/attachments`)
      .set("authorization", `Bearer ${token}`);
    expect(after.body.data).toHaveLength(0);
  });

  it("rejects viewers and disallowed file types", async () => {
    const admin = await tokenFor("administrator");
    const viewer = await tokenFor("viewer");
    const asset = await createAsset(`${prefix}-attachment-rules.example.com`);

    const denied = await request
      .post(`/api/v1/assets/${asset.id}/attachments`)
      .set("authorization", `Bearer ${viewer}`)
      .attach("file", Buffer.from("hello"), { filename: "notes.txt", contentType: "text/plain" });
    expect(denied.status).toBe(403);

    const blocked = await request
      .post(`/api/v1/assets/${asset.id}/attachments`)
      .set("authorization", `Bearer ${admin}`)
      .attach("file", Buffer.from("MZ"), { filename: "malware.exe", contentType: "application/x-msdownload" });
    expect(blocked.status).toBe(400);
  });
});

describe("data quality centre", () => {
  it("summarises and lists incomplete or expiring records", async () => {
    const token = await tokenFor("administrator");
    const viewer = await tokenFor("viewer");
    const old = new Date(Date.now() - 30 * 86_400_000);

    const missingOwner = await createAsset(`${prefix}-dq-owner.example.com`, {
      serialNumber: `${prefix}-serial-1`,
      assetTag: `${prefix}-tag-1`,
      warrantyEnd: old,
    });
    await createAsset(`${prefix}-dq-duplicate-a.example.com`, { serialNumber: `${prefix}-dupe` });
    await createAsset(`${prefix}-dq-duplicate-b.example.com`, { serialNumber: `${prefix}-DUPE` });

    const summary = await request.get("/api/v1/data-quality/summary").set("authorization", `Bearer ${viewer}`);
    expect(summary.status).toBe(200);
    const issues = summary.body.data.issues as Array<{ key: string; count: number }>;
    expect(issues.find((issue) => issue.key === "missing_owner")!.count).toBeGreaterThanOrEqual(1);
    expect(issues.find((issue) => issue.key === "warranty_expired")!.count).toBeGreaterThanOrEqual(1);
    expect(summary.body.data.duplicateGroups).toBeGreaterThanOrEqual(1);

    const list = await request
      .get("/api/v1/data-quality/issues/missing_owner?pageSize=200")
      .set("authorization", `Bearer ${viewer}`);
    expect(list.status).toBe(200);
    expect(list.body.data.some((asset: { id: string }) => asset.id === missingOwner.id)).toBe(true);

    const invalid = await request
      .get("/api/v1/data-quality/issues/not_a_check")
      .set("authorization", `Bearer ${token}`);
    expect(invalid.status).toBe(422);

    const duplicates = await request
      .get("/api/v1/data-quality/duplicates?pageSize=200")
      .set("authorization", `Bearer ${viewer}`);
    expect(duplicates.status).toBe(200);
    expect(
      duplicates.body.data.some(
        (group: { field: string; value: string; assets: Array<{ id: string }> }) =>
          group.field === "serialNumber" && group.value === `${prefix}-dupe` && group.assets.length === 2,
      ),
    ).toBe(true);
  });
});
