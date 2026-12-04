import { afterAll, describe, expect, it } from "vitest";
import supertest from "supertest";
import { app, cleanupUsers, login, prisma, createTestUser } from "../helpers";

const request = supertest(app);
const prefix = `test-integration-${Date.now()}`;

async function adminToken(): Promise<string> {
  const user = await createTestUser("administrator");
  await login(user);
  return user.token!;
}

async function createCredential(token: string, name: string): Promise<string> {
  const response = await request
    .post("/api/v1/integrations/credentials")
    .set("authorization", `Bearer ${token}`)
    .send({ name, username: "svc-user", secret: "super-secret", secretType: "password" });

  expect(response.status).toBe(201);
  return response.body.data.id as string;
}

async function createIntegration(token: string, name: string, credentialId?: string): Promise<string> {
  const response = await request
    .post("/api/v1/integrations")
    .set("authorization", `Bearer ${token}`)
    .send({
      name,
      type: "vmware",
      endpoint: "https://vcenter.example.test",
      config: { hosts: [{ hostname: "esxi-01.example.test" }] },
      ...(credentialId ? { credentialId } : {}),
    });

  expect(response.status).toBe(201);
  return response.body.data.id as string;
}

afterAll(async () => {
  await prisma.integration.deleteMany({ where: { name: { startsWith: prefix } } });
  await prisma.credentialReference.deleteMany({ where: { name: { startsWith: prefix } } });
  await cleanupUsers();
  await prisma.$disconnect();
});

describe("integration updates", () => {
  it("updates fields and clears the attached credential", async () => {
    const token = await adminToken();
    const credentialId = await createCredential(token, `${prefix}-credential`);
    const integrationId = await createIntegration(token, `${prefix}-edit`, credentialId);

    const response = await request
      .patch(`/api/v1/integrations/${integrationId}`)
      .set("authorization", `Bearer ${token}`)
      .send({
        name: `${prefix}-edited`,
        endpoint: "https://vcenter-2.example.test",
        vendor: "Broadcom",
        schedule: "0 3 * * *",
        config: { hosts: [{ hostname: "esxi-02.example.test" }], skipTlsVerify: true },
        credentialId: "",
        isEnabled: false,
      });

    expect(response.status).toBe(200);
    expect(response.body.data).toMatchObject({
      name: `${prefix}-edited`,
      endpoint: "https://vcenter-2.example.test",
      vendor: "Broadcom",
      schedule: "0 3 * * *",
      isEnabled: false,
      credential: null,
    });
    expect(response.body.data.config).toMatchObject({
      hosts: [{ hostname: "esxi-02.example.test" }],
      skipTlsVerify: true,
    });

    const stored = await prisma.integration.findUniqueOrThrow({ where: { id: integrationId } });
    expect(stored.credentialId).toBeNull();

    const cleared = await request
      .patch(`/api/v1/integrations/${integrationId}`)
      .set("authorization", `Bearer ${token}`)
      .send({ endpoint: "" });
    expect(cleared.status).toBe(200);
    expect(cleared.body.data.endpoint).toBeNull();
  });

  it("rejects duplicate names, unknown credentials and type changes", async () => {
    const token = await adminToken();
    await createIntegration(token, `${prefix}-duplicate-a`);
    const integrationId = await createIntegration(token, `${prefix}-duplicate-b`);

    const duplicate = await request
      .patch(`/api/v1/integrations/${integrationId}`)
      .set("authorization", `Bearer ${token}`)
      .send({ name: `${prefix}-duplicate-a` });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe("CONFLICT");

    const unknownCredential = await request
      .patch(`/api/v1/integrations/${integrationId}`)
      .set("authorization", `Bearer ${token}`)
      .send({ credentialId: "00000000-0000-4000-8000-000000000099" });
    expect(unknownCredential.status).toBe(400);
    expect(unknownCredential.body.error.code).toBe("BAD_REQUEST");

    const typeChange = await request
      .patch(`/api/v1/integrations/${integrationId}`)
      .set("authorization", `Bearer ${token}`)
      .send({ type: "ansible" });
    expect(typeChange.status).toBe(400);
    expect(typeChange.body.error.code).toBe("BAD_REQUEST");
    expect(typeChange.body.error.message).toBe("The integration type cannot be changed after creation");
  });
});

describe("credential deletion", () => {
  it("refuses to delete a credential in use, then succeeds once detached", async () => {
    const token = await adminToken();
    const credentialId = await createCredential(token, `${prefix}-delete`);
    await createIntegration(token, `${prefix}-uses-credential`, credentialId);

    const inUse = await request
      .delete(`/api/v1/integrations/credentials/${credentialId}`)
      .set("authorization", `Bearer ${token}`);
    expect(inUse.status).toBe(409);
    expect(inUse.body.error.code).toBe("CONFLICT");

    const integration = await prisma.integration.findFirstOrThrow({ where: { name: `${prefix}-uses-credential` } });
    const detach = await request
      .patch(`/api/v1/integrations/${integration.id}`)
      .set("authorization", `Bearer ${token}`)
      .send({ credentialId: null });
    expect(detach.status).toBe(200);
    expect(detach.body.data.credential).toBeNull();

    const deleted = await request
      .delete(`/api/v1/integrations/credentials/${credentialId}`)
      .set("authorization", `Bearer ${token}`);
    expect(deleted.status).toBe(204);
    expect(await prisma.credentialReference.findUnique({ where: { id: credentialId } })).toBeNull();
  });

  it("releases the credential when its integration is deleted", async () => {
    const token = await adminToken();
    const credentialId = await createCredential(token, `${prefix}-released`);
    const integrationId = await createIntegration(token, `${prefix}-deleted`, credentialId);

    const removed = await request
      .delete(`/api/v1/integrations/${integrationId}`)
      .set("authorization", `Bearer ${token}`);
    expect(removed.status).toBe(204);

    const stored = await prisma.integration.findUniqueOrThrow({ where: { id: integrationId } });
    expect(stored.deletedAt).not.toBeNull();
    expect(stored.credentialId).toBeNull();

    const deleted = await request
      .delete(`/api/v1/integrations/credentials/${credentialId}`)
      .set("authorization", `Bearer ${token}`);
    expect(deleted.status).toBe(204);
  });
});
