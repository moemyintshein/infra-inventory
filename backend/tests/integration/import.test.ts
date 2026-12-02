import { afterAll, describe, expect, it } from "vitest";
import supertest from "supertest";
import { app, cleanupUsers, login, prisma, createTestUser } from "../helpers";

const request = supertest(app);

async function adminToken(): Promise<string> {
  const user = await createTestUser("administrator");
  await login(user);
  return user.token!;
}

afterAll(async () => {
  await prisma.importJob.deleteMany({ where: { filename: { contains: "test-import" } } });
  await prisma.asset.deleteMany({ where: { hostname: { startsWith: "test-import" } } });
  await cleanupUsers();
  await prisma.$disconnect();
});

describe("CSV import", () => {
  it("serves a downloadable template", async () => {
    const token = await adminToken();
    const response = await request.get("/api/v1/import/templates/server").set("authorization", `Bearer ${token}`);
    expect(response.status).toBe(200);
    expect(response.headers["content-type"]).toContain("text/csv");
    expect(response.text).toContain("hostname");
    expect(response.text).toContain("asset_tag");
  });

  it("validates rows and reports row-level errors in preview", async () => {
    const token = await adminToken();
    const csv = [
      "hostname,asset_tag,asset_type,environment,owner_name",
      "test-import-01.example.com,TEST-IMP-01,Physical Server,Staging,Platform Team",
      ",TEST-IMP-02,Physical Server,Staging,Platform Team",
    ].join("\n");

    const response = await request
      .post("/api/v1/import/preview")
      .set("authorization", `Bearer ${token}`)
      .field("type", "server")
      .attach("file", Buffer.from(csv), "test-import-servers.csv");

    expect(response.status).toBe(201);
    expect(response.body.data.totalRows).toBe(2);
    expect(response.body.data.validRows).toBe(1);
    expect(response.body.data.errorRows).toBe(1);
    expect(response.body.data.errors[0].rowNumber).toBe(3);
    expect(response.body.data.errors[0].field).toBe("hostname");
  });

  it("commits a valid import transactionally and records history", async () => {
    const token = await adminToken();
    const csv = [
      "hostname,asset_tag,asset_type,environment,location_code,owner_name",
      "test-import-commit-01.example.com,TEST-IMP-C1,Physical Server,Staging,DC1,Platform Team",
      "test-import-commit-02.example.com,TEST-IMP-C2,Physical Server,Staging,DC1,Platform Team",
    ].join("\n");

    const preview = await request
      .post("/api/v1/import/preview")
      .set("authorization", `Bearer ${token}`)
      .field("type", "server")
      .attach("file", Buffer.from(csv), "test-import-commit.csv");

    expect(preview.status).toBe(201);
    const jobId = preview.body.data.importJobId as string;

    const commit = await request
      .post(`/api/v1/import/${jobId}/commit`)
      .set("authorization", `Bearer ${token}`)
      .send({ mode: "upsert" });

    expect(commit.status).toBe(200);
    expect(commit.body.data.created).toBe(2);

    const asset = await prisma.asset.findFirst({ where: { hostname: "test-import-commit-01.example.com" } });
    expect(asset).not.toBeNull();
    expect(asset?.source).toBe("import");

    const history = await request.get("/api/v1/import/jobs").set("authorization", `Bearer ${token}`);
    expect(history.status).toBe(200);
    expect(history.body.data.some((job: { id: string }) => job.id === jobId)).toBe(true);
  });

  it("rejects unsupported file types", async () => {
    const token = await adminToken();
    const response = await request
      .post("/api/v1/import/preview")
      .set("authorization", `Bearer ${token}`)
      .field("type", "server")
      .attach("file", Buffer.from("not a spreadsheet"), "test-import.txt");
    expect(response.status).toBe(400);
  });
});
