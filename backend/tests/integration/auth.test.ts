import { afterAll, describe, expect, it } from "vitest";
import supertest from "supertest";
import { app, cleanupUsers, login, prisma, createTestUser } from "../helpers";

const request = supertest(app);

afterAll(async () => {
  await prisma.asset.deleteMany({ where: { hostname: { startsWith: "test-" } } });
  await cleanupUsers();
  await prisma.$disconnect();
});

describe("authentication", () => {
  it("rejects requests without a token", async () => {
    const response = await request.get("/api/v1/assets");
    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe("UNAUTHORIZED");
  });

  it("rejects invalid credentials with a generic message", async () => {
    const user = await createTestUser("viewer");
    const response = await request.post("/api/v1/auth/login").send({ email: user.email, password: "not-the-password" });
    expect(response.status).toBe(401);
    expect(response.body.error.message).toBe("Invalid email or password");
  });

  it("signs in a valid user and returns permissions", async () => {
    const user = await createTestUser("engineer");
    const response = await request.post("/api/v1/auth/login").send({ email: user.email, password: user.password });
    expect(response.status).toBe(200);
    expect(response.body.data.accessToken).toBeTruthy();
    expect(response.body.data.user.permissions).toContain("asset:read");
    expect(response.headers["set-cookie"]?.[0]).toContain("iv_refresh=");
  });

  it("returns the current user with a valid token", async () => {
    const user = await createTestUser("auditor");
    await login(user);
    const response = await request.get("/api/v1/auth/me").set("authorization", `Bearer ${user.token}`);
    expect(response.status).toBe(200);
    expect(response.body.data.email).toBe(user.email);
    expect(response.body.data.permissions).toContain("audit:read");
  });

  it("does not leak the password hash", async () => {
    const user = await createTestUser("viewer");
    await login(user);
    const response = await request.get("/api/v1/auth/me").set("authorization", `Bearer ${user.token}`);
    expect(JSON.stringify(response.body)).not.toContain("passwordHash");
    expect(JSON.stringify(response.body)).not.toContain("$argon2");
  });
});

describe("RBAC", () => {
  it("forbids a viewer from creating assets", async () => {
    const viewer = await createTestUser("viewer");
    await login(viewer);
    const assetType = await prisma.assetType.findFirstOrThrow();

    const response = await request
      .post("/api/v1/assets")
      .set("authorization", `Bearer ${viewer.token}`)
      .send({ hostname: "test-viewer-forbidden", assetTypeId: assetType.id });

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe("FORBIDDEN");
  });

  it("forbids an engineer from managing users", async () => {
    const engineer = await createTestUser("engineer");
    await login(engineer);
    const response = await request.get("/api/v1/users").set("authorization", `Bearer ${engineer.token}`);
    expect(response.status).toBe(403);
  });

  it("allows an auditor to read audit logs but not write assets", async () => {
    const auditor = await createTestUser("auditor");
    await login(auditor);
    const logs = await request.get("/api/v1/audit-logs").set("authorization", `Bearer ${auditor.token}`);
    expect(logs.status).toBe(200);

    const assetType = await prisma.assetType.findFirstOrThrow();
    const create = await request
      .post("/api/v1/assets")
      .set("authorization", `Bearer ${auditor.token}`)
      .send({ hostname: "test-auditor-forbidden", assetTypeId: assetType.id });
    expect(create.status).toBe(403);
  });
});
