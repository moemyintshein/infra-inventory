import { PrismaClient } from "@prisma/client";
import supertest from "supertest";
import { hashPassword } from "../src/lib/password";
import { createApp } from "../src/app";

export const prisma = new PrismaClient();

export const app = createApp();

export interface TestUser {
  id: string;
  email: string;
  password: string;
  token?: string;
}

const sharedPassword = "TestPassword!2026";

export async function createTestUser(roleSlug: string, email?: string): Promise<TestUser> {
  const role = await prisma.role.findUniqueOrThrow({ where: { slug: roleSlug } });
  const address = email ?? `${roleSlug}-${Date.now()}-${Math.floor(Math.random() * 1000)}@example.test`;
  const passwordHash = await hashPassword(sharedPassword);

  const user = await prisma.user.create({
    data: {
      email: address,
      firstName: roleSlug,
      lastName: "Tester",
      passwordHash,
      mustChangePassword: false,
      roles: { create: [{ roleId: role.id }] },
    },
  });

  return { id: user.id, email: address, password: sharedPassword };
}

export async function login(user: TestUser): Promise<string> {
  const response = await supertest(app).post("/api/v1/auth/login").send({ email: user.email, password: user.password });
  if (response.status !== 200) {
    throw new Error(`Login failed: ${response.status} ${JSON.stringify(response.body)}`);
  }
  user.token = response.body.data.accessToken as string;
  return user.token;
}

export async function adminUser(): Promise<TestUser> {
  const user = await createTestUser("administrator");
  await login(user);
  return user;
}

export async function viewerUser(): Promise<TestUser> {
  const user = await createTestUser("viewer");
  await login(user);
  return user;
}

export async function cleanupUsers(): Promise<void> {
  await prisma.user.deleteMany({ where: { email: { endsWith: "@example.test" } } });
}
