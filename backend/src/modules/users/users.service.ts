import { ROLE_SLUGS } from "@infravault/shared";
import type { Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { hashPassword } from "../../lib/password";
import { BadRequestError, ConflictError, NotFoundError } from "../../lib/errors";
import { recordAudit, type AuditActor } from "../../lib/audit";
import { revokeUserTokens } from "../../lib/redis";
import type { Request } from "express";
import { buildMeta, type ListMeta } from "@infravault/shared";

const userInclude = {
  roles: { include: { role: { select: { id: true, name: true, slug: true } } } },
} satisfies Prisma.UserInclude;

export interface UserListItem {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  isActive: boolean;
  mustChangePassword: boolean;
  authSource: "local" | "ad";
  otpEnabled: boolean;
  lastLoginAt: Date | null;
  createdAt: Date;
  roles: Array<{ id: string; name: string; slug: string }>;
}

function toListItem(user: Prisma.UserGetPayload<{ include: typeof userInclude }>): UserListItem {
  return {
    id: user.id,
    email: user.email,
    firstName: user.firstName,
    lastName: user.lastName,
    isActive: user.isActive,
    mustChangePassword: user.mustChangePassword,
    authSource: user.authSource,
    otpEnabled: user.otpEnabled,
    lastLoginAt: user.lastLoginAt,
    createdAt: user.createdAt,
    roles: user.roles.map((userRole) => userRole.role),
  };
}

export async function listUsers(params: {
  page: number;
  pageSize: number;
  q?: string;
  isActive?: boolean;
  roleId?: string;
}): Promise<{ items: UserListItem[]; meta: ListMeta }> {
  const where: Prisma.UserWhereInput = {
    deletedAt: null,
    ...(params.isActive === undefined ? {} : { isActive: params.isActive }),
    ...(params.roleId ? { roles: { some: { roleId: params.roleId } } } : {}),
    ...(params.q
      ? {
          OR: [
            { email: { contains: params.q, mode: "insensitive" } },
            { firstName: { contains: params.q, mode: "insensitive" } },
            { lastName: { contains: params.q, mode: "insensitive" } },
          ],
        }
      : {}),
  };

  const [total, users] = await prisma.$transaction([
    prisma.user.count({ where }),
    prisma.user.findMany({
      where,
      include: userInclude,
      orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
      skip: (params.page - 1) * params.pageSize,
      take: params.pageSize,
    }),
  ]);

  return { items: users.map(toListItem), meta: buildMeta(total, params.page, params.pageSize) };
}

export async function getUser(id: string): Promise<UserListItem> {
  const user = await prisma.user.findFirst({ where: { id, deletedAt: null }, include: userInclude });
  if (!user) throw new NotFoundError("User");
  return toListItem(user);
}

async function assertRolesExist(roleIds: string[]): Promise<void> {
  const count = await prisma.role.count({ where: { id: { in: roleIds } } });
  if (count !== new Set(roleIds).size) {
    throw new BadRequestError("One or more selected roles do not exist");
  }
}

async function assertNotLastAdministrator(userId: string, actorId: string): Promise<void> {
  const adminRole = await prisma.role.findUnique({ where: { slug: "administrator" } });
  if (!adminRole) return;

  const userRole = await prisma.userRole.findUnique({
    where: { userId_roleId: { userId, roleId: adminRole.id } },
  });
  if (!userRole) return;

  const remaining = await prisma.userRole.count({
    where: {
      roleId: adminRole.id,
      user: { isActive: true, deletedAt: null, id: { not: userId } },
    },
  });
  if (remaining === 0) {
    throw new ConflictError(
      actorId === userId
        ? "You cannot remove the last administrator role from your own account"
        : "At least one active administrator must remain",
    );
  }
}

export async function createUser(
  input: {
    email: string;
    firstName: string;
    lastName: string;
    password: string;
    roleIds: string[];
    mustChangePassword?: boolean;
    isActive?: boolean;
  },
  actor: AuditActor,
  req: Request,
): Promise<UserListItem> {
  await assertRolesExist(input.roleIds);

  const existing = await prisma.user.findUnique({ where: { email: input.email } });
  if (existing) throw new ConflictError("A user with this email address already exists");

  const passwordHash = await hashPassword(input.password);
  const user = await prisma.user.create({
    data: {
      email: input.email,
      firstName: input.firstName,
      lastName: input.lastName,
      passwordHash,
      isActive: input.isActive ?? true,
      mustChangePassword: input.mustChangePassword ?? true,
      roles: { create: [...new Set(input.roleIds)].map((roleId) => ({ roleId })) },
    },
    include: userInclude,
  });

  await recordAudit({
    action: "user.created",
    entityType: "user",
    entityId: user.id,
    changes: { email: user.email, roleIds: input.roleIds },
    actor,
    req,
  });

  return toListItem(user);
}

export async function updateUser(
  id: string,
  input: {
    firstName?: string;
    lastName?: string;
    email?: string;
    isActive?: boolean;
    roleIds?: string[];
    mustChangePassword?: boolean;
  },
  actor: AuditActor,
  req: Request,
): Promise<UserListItem> {
  const existing = await prisma.user.findFirst({ where: { id, deletedAt: null }, include: { roles: true } });
  if (!existing) throw new NotFoundError("User");

  if (input.roleIds) {
    await assertRolesExist(input.roleIds);
    const losesAdmin = !input.roleIds.length;
    if (losesAdmin) throw new BadRequestError("A user must have at least one role");
  }

  if (input.roleIds) {
    const adminRole = await prisma.role.findUnique({ where: { slug: "administrator" } });
    const removesAdmin = adminRole && !input.roleIds.includes(adminRole.id);
    if (removesAdmin) await assertNotLastAdministrator(id, actor.id);
  }

  if (input.isActive === false && actor.id === id) {
    throw new BadRequestError("You cannot deactivate your own account");
  }

  if (input.email && input.email !== existing.email) {
    const duplicate = await prisma.user.findUnique({ where: { email: input.email } });
    if (duplicate) throw new ConflictError("A user with this email address already exists");
  }

  const updated = await prisma.$transaction(async (tx) => {
    if (input.roleIds) {
      await tx.userRole.deleteMany({ where: { userId: id } });
      await tx.userRole.createMany({
        data: [...new Set(input.roleIds)].map((roleId) => ({ userId: id, roleId })),
      });
    }
    return tx.user.update({
      where: { id },
      data: {
        firstName: input.firstName,
        lastName: input.lastName,
        email: input.email,
        isActive: input.isActive,
        mustChangePassword: input.mustChangePassword,
        ...(input.isActive === false || input.roleIds ? { tokenVersion: { increment: 1 } } : {}),
      },
      include: userInclude,
    });
  });

  if (input.isActive === false || input.roleIds) {
    await prisma.refreshToken.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } });
    await revokeUserTokens(id, updated.tokenVersion);
  }

  await recordAudit({
    action: "user.updated",
    entityType: "user",
    entityId: id,
    changes: input,
    actor,
    req,
  });

  return toListItem(updated);
}

export async function resetUserPassword(
  id: string,
  newPassword: string,
  mustChangePassword: boolean,
  actor: AuditActor,
  req: Request,
): Promise<void> {
  const user = await prisma.user.findFirst({ where: { id, deletedAt: null } });
  if (!user) throw new NotFoundError("User");
  if (user.authSource === "ad") {
    throw new BadRequestError("This account's password is managed by Active Directory and cannot be reset here");
  }

  const passwordHash = await hashPassword(newPassword);
  const updated = await prisma.user.update({
    where: { id },
    data: {
      passwordHash,
      mustChangePassword,
      tokenVersion: { increment: 1 },
      failedLoginCount: 0,
      lockedUntil: null,
    },
  });
  await prisma.refreshToken.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } });
  await revokeUserTokens(id, updated.tokenVersion);

  await recordAudit({
    action: "user.password_reset",
    entityType: "user",
    entityId: id,
    actor,
    req,
  });
}

export async function deleteUser(id: string, actor: AuditActor, req: Request): Promise<void> {
  if (id === actor.id) throw new BadRequestError("You cannot delete your own account");
  await assertNotLastAdministrator(id, actor.id);

  const user = await prisma.user.findFirst({ where: { id, deletedAt: null } });
  if (!user) throw new NotFoundError("User");

  const updated = await prisma.user.update({
    where: { id },
    data: {
      deletedAt: new Date(),
      isActive: false,
      email: `${user.email}.deleted.${Date.now()}`,
      tokenVersion: { increment: 1 },
    },
  });
  await prisma.refreshToken.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } });
  await revokeUserTokens(id, updated.tokenVersion);

  await recordAudit({
    action: "user.deleted",
    entityType: "user",
    entityId: id,
    changes: { email: user.email },
    actor,
    req,
  });
}

export const SYSTEM_ROLE_SLUGS: readonly string[] = ROLE_SLUGS;
