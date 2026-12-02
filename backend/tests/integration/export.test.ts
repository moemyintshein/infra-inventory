import { afterAll, describe, expect, it } from "vitest";
import supertest from "supertest";
import { app, cleanupUsers, createTestUser, login, prisma } from "../helpers";

const request = supertest(app);
const prefix = `test-export-${Date.now()}`;

async function adminToken(): Promise<string> {
  const user = await createTestUser("administrator");
  await login(user);
  return user.token!;
}

afterAll(async () => {
  await prisma.storageSystem.deleteMany({ where: { name: { startsWith: prefix } } });
  await prisma.application.deleteMany({ where: { code: { startsWith: prefix } } });
  await cleanupUsers();
  await prisma.$disconnect();
});

describe("inventory exports", () => {
  it("exports storage systems as CSV and respects filters", async () => {
    const token = await adminToken();
    const name = `${prefix}-storage`;
    await prisma.storageSystem.create({ data: { name, vendor: "Dell", totalBytes: BigInt(1024 ** 3) } });

    const response = await request
      .get("/api/v1/export/storage-systems")
      .query({ q: name, format: "csv" })
      .set("authorization", `Bearer ${token}`);

    expect(response.status).toBe(200);
    expect(response.headers["content-type"]).toContain("text/csv");
    expect(response.headers["content-disposition"]).toContain(".csv");
    expect(response.text).toContain(name);
  });

  it("exports applications as XLSX with the active filters", async () => {
    const token = await adminToken();
    const code = `${prefix}-app`;
    await prisma.application.create({ data: { name: "Export Test App", code, status: "active" } });

    const response = await request
      .get("/api/v1/export/applications")
      .query({ q: code, format: "xlsx" })
      .set("authorization", `Bearer ${token}`)
      .buffer(true)
      .parse((res, callback) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => chunks.push(chunk));
        res.on("end", () => callback(null, Buffer.concat(chunks)));
      });

    expect(response.status).toBe(200);
    expect(response.headers["content-type"]).toContain("spreadsheetml");
    expect(response.headers["content-disposition"]).toContain(".xlsx");
    expect((response.body as Buffer).length).toBeGreaterThan(0);
  });

  it("denies export when the role lacks export:run", async () => {
    const viewer = await createTestUser("viewer");
    await login(viewer);

    const response = await request
      .get("/api/v1/export/storage-systems")
      .set("authorization", `Bearer ${viewer.token}`);

    expect(response.status).toBe(403);
  });
});
