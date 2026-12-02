import { afterAll, describe, expect, it } from "vitest";
import supertest from "supertest";
import { app, cleanupUsers, login, prisma, createTestUser } from "../helpers";

const request = supertest(app);
const stamp = Date.now();
const prefix = `test-p2-${stamp}`;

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
  expect(response.status).toBe(201);
  return response.body.data.id as string;
}

afterAll(async () => {
  await prisma.maintenanceRecord.deleteMany({ where: { title: { startsWith: prefix } } });
  await prisma.document.deleteMany({ where: { title: { startsWith: prefix } } });
  await prisma.asset.deleteMany({ where: { hostname: { startsWith: prefix } } });
  await cleanupUsers();
  await prisma.$disconnect();
});

describe("Phase 2 — documentation, maintenance, reports and audit", () => {
  it("versions documents and records an audit trail", async () => {
    const token = await adminToken();
    const assetId = await makeAsset(token, `${prefix}-doc.example.com`);

    const created = await request
      .post("/api/v1/documents")
      .set("authorization", `Bearer ${token}`)
      .send({
        title: `${prefix} recovery runbook`,
        category: "troubleshooting",
        content: "# Step 1",
        tags: ["recovery", prefix],
        relatedAssetId: assetId,
        changeNote: "Initial version",
      });
    expect(created.status).toBe(201);
    const documentId = created.body.data.id as string;
    expect(created.body.data.version).toBe(1);
    expect(created.body.data.tags).toEqual(["recovery", prefix]);

    const updated = await request
      .patch(`/api/v1/documents/${documentId}`)
      .set("authorization", `Bearer ${token}`)
      .send({ content: "# Step 1\n\n# Step 2", changeNote: "Add second step" });
    expect(updated.status).toBe(200);
    expect(updated.body.data.version).toBe(2);

    const versions = await request
      .get(`/api/v1/documents/${documentId}/versions`)
      .set("authorization", `Bearer ${token}`);
    expect(versions.status).toBe(200);
    expect(versions.body.data).toHaveLength(2);
    expect(versions.body.data[0].version).toBe(2);

    const search = await request
      .get("/api/v1/documents")
      .query({ q: prefix, tag: prefix })
      .set("authorization", `Bearer ${token}`);
    expect(search.status).toBe(200);
    expect(search.body.data).toHaveLength(1);

    const audit = await prisma.auditLog.findMany({
      where: { entityType: "document", entityId: documentId },
      orderBy: { createdAt: "asc" },
    });
    expect(audit.map((entry) => entry.action)).toEqual(["document.created", "document.updated"]);
  });

  it("creates and completes a maintenance record", async () => {
    const token = await adminToken();
    const assetId = await makeAsset(token, `${prefix}-maint.example.com`);
    const start = new Date(Date.now() + 60 * 60 * 1000);

    const created = await request
      .post("/api/v1/maintenance")
      .set("authorization", `Bearer ${token}`)
      .send({
        assetId,
        title: `${prefix} firmware upgrade`,
        description: "Upgrade BIOS and iLO",
        type: "upgrade",
        startTime: start.toISOString(),
        endTime: new Date(start.getTime() + 30 * 60 * 1000).toISOString(),
        performedBy: "Test Engineer",
        result: "pending",
      });
    expect(created.status).toBe(201);
    const recordId = created.body.data.id as string;

    const updated = await request
      .patch(`/api/v1/maintenance/${recordId}`)
      .set("authorization", `Bearer ${token}`)
      .send({ result: "success", remarks: "Completed without downtime" });
    expect(updated.status).toBe(200);
    expect(updated.body.data.result).toBe("success");

    const listed = await request
      .get("/api/v1/maintenance")
      .query({ assetId, type: "upgrade" })
      .set("authorization", `Bearer ${token}`);
    expect(listed.status).toBe(200);
    expect(listed.body.data.some((row: { id: string }) => row.id === recordId)).toBe(true);

    const audit = await prisma.auditLog.findMany({
      where: { entityType: "maintenance", entityId: recordId },
      orderBy: { createdAt: "asc" },
    });
    expect(audit.map((entry) => entry.action)).toEqual(["maintenance.created", "maintenance.updated"]);
  });

  it("runs reports and exports CSV/XLSX", async () => {
    const token = await adminToken();
    await makeAsset(token, `${prefix}-report.example.com`);

    const reports = await request.get("/api/v1/reports").set("authorization", `Bearer ${token}`);
    expect(reports.status).toBe(200);
    expect(reports.body.data.some((report: { key: string }) => report.key === "total-infrastructure-inventory")).toBe(true);
    expect(reports.body.data.some((report: { key: string }) => report.key === "assets-without-owners")).toBe(true);

    const inventory = await request
      .get("/api/v1/reports/total-infrastructure-inventory")
      .set("authorization", `Bearer ${token}`);
    expect(inventory.status).toBe(200);
    expect(inventory.body.data.rowCount).toBeGreaterThan(0);

    const csv = await request
      .get("/api/v1/reports/total-infrastructure-inventory/export")
      .query({ format: "csv" })
      .set("authorization", `Bearer ${token}`)
      .buffer(true)
      .parse((res, callback) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => chunks.push(chunk));
        res.on("end", () => callback(null, Buffer.concat(chunks)));
      });
    expect(csv.status).toBe(200);
    expect(csv.headers["content-type"]).toContain("text/csv");
    expect(csv.headers["content-disposition"]).toContain(".csv");

    const xlsx = await request
      .get("/api/v1/reports/total-infrastructure-inventory/export")
      .query({ format: "xlsx" })
      .set("authorization", `Bearer ${token}`)
      .buffer(true)
      .parse((res, callback) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => chunks.push(chunk));
        res.on("end", () => callback(null, Buffer.concat(chunks)));
      });
    expect(xlsx.status).toBe(200);
    expect(xlsx.headers["content-type"]).toContain("spreadsheetml");
    expect(xlsx.headers["content-disposition"]).toContain(".xlsx");
  });

  it("returns asset audit history after an update", async () => {
    const token = await adminToken();
    const assetId = await makeAsset(token, `${prefix}-audit.example.com`);

    const updated = await request
      .patch(`/api/v1/assets/${assetId}`)
      .set("authorization", `Bearer ${token}`)
      .send({ ownerName: "Audit Owner" });
    expect(updated.status).toBe(200);

    const audit = await request
      .get(`/api/v1/assets/${assetId}/audit`)
      .set("authorization", `Bearer ${token}`);
    expect(audit.status).toBe(200);
    const actions = (audit.body.data as Array<{ action: string }>).map((entry) => entry.action);
    expect(actions).toContain("asset.created");
    expect(actions).toContain("asset.updated");
  });
});
