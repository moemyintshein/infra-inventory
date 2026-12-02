import type { Prisma } from "@prisma/client";
import type { Request } from "express";
import { prisma } from "../../lib/prisma";
import { BadRequestError, ConflictError, NotFoundError } from "../../lib/errors";
import { recordAudit, type AuditActor } from "../../lib/audit";

export interface RoleDetail {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  isSystem: boolean;
  permissions: string[];
  userCount: number;
  createdAt: Date;
}

const roleInclude = {
  permissions: { include: { permission: { select: { key: true } } } },
  _count: { select: { users: true } },
} satisfies Prisma.RoleInclude;

function toRoleDetail(role: Prisma.RoleGetPayload<{ include: typeof roleInclude }>): RoleDetail {
  return {
    id: role.id,
    name: role.name,
    slug: role.slug,
    description: role.description,
    isSystem: role.isSystem,
    permissions: role.permissions.map((item) => item.permission.key).sort(),
    userCount: role._count.users,
    createdAt: role.createdAt,
  };
}

export async function listRoles(): Promise<RoleDetail[]> {
  const roles = await prisma.role.findMany({ include: roleInclude, orderBy: { name: "asc" } });
  return roles.map(toRoleDetail);
}

export async function getRole(id: string): Promise<RoleDetail> {
  const role = await prisma.role.findUnique({ where: { id }, include: roleInclude });
  if (!role) throw new NotFoundError("Role");
  return toRoleDetail(role);
}

export async function listPermissions(): Promise<Array<{ key: string; module: string; action: string; description: string | null }>> {
  return prisma.permission.findMany({
    select: { key: true, module: true, action: true, description: true },
    orderBy: [{ module: "asc" }, { action: "asc" }],
  });
}

function slugify(raw: string): string {
  return raw
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

async function resolvePermissionIds(keys: string[]): Promise<string[]> {
  if (keys.length === 0) return [];
  const permissions = await prisma.permission.findMany({ where: { key: { in: keys } }, select: { id: true, key: true } });
  if (permissions.length !== new Set(keys).size) {
    const known = new Set(permissions.map((p) => p.key));
    const unknown = keys.filter((key) => !known.has(key));
    throw new BadRequestError("Unknown permissions", { unknown });
  }
  return permissions.map((permission) => permission.id);
}

export async function createRole(
  input: { name: string; description?: string; permissionKeys: string[] },
  actor: AuditActor,
  req: Request,
): Promise<RoleDetail> {
  const slug = slugify(input.name);
  if (!slug) throw new BadRequestError("Role name must contain letters or numbers");

  const duplicate = await prisma.role.findFirst({ where: { OR: [{ name: input.name }, { slug }] } });
  if (duplicate) throw new ConflictError("A role with this name already exists");

  const permissionIds = await resolvePermissionIds(input.permissionKeys);
  const role = await prisma.role.create({
    data: {
      name: input.name,
      slug,
      description: input.description,
      isSystem: false,
      permissions: { create: permissionIds.map((permissionId) => ({ permissionId })) },
    },
    include: roleInclude,
  });

  await recordAudit({
    action: "role.created",
    entityType: "role",
    entityId: role.id,
    changes: { name: role.name, permissions: input.permissionKeys },
    actor,
    req,
  });

  return toRoleDetail(role);
}

export async function updateRole(
  id: string,
  input: { name?: string; description?: string; permissionKeys?: string[] },
  actor: AuditActor,
  req: Request,
): Promise<RoleDetail> {
  const existing = await prisma.role.findUnique({ where: { id } });
  if (!existing) throw new NotFoundError("Role");
  if (existing.isSystem) throw new BadRequestError("System roles cannot be modified");

  if (input.name && input.name !== existing.name) {
    const duplicate = await prisma.role.findFirst({ where: { name: input.name, id: { not: id } } });
    if (duplicate) throw new ConflictError("A role with this name already exists");
  }

  const permissionIds = input.permissionKeys ? await resolvePermissionIds(input.permissionKeys) : undefined;

  const role = await prisma.$transaction(async (tx) => {
    if (permissionIds) {
      await tx.rolePermission.deleteMany({ where: { roleId: id } });
      if (permissionIds.length > 0) {
        await tx.rolePermission.createMany({ data: permissionIds.map((permissionId) => ({ roleId: id, permissionId })) });
      }
    }
    return tx.role.update({
      where: { id },
      data: { name: input.name, description: input.description },
      include: roleInclude,
    });
  });

  await recordAudit({
    action: "role.updated",
    entityType: "role",
    entityId: id,
    changes: input,
    actor,
    req,
  });

  return toRoleDetail(role);
}

export async function deleteRole(id: string, actor: AuditActor, req: Request): Promise<void> {
  const role = await prisma.role.findUnique({ where: { id }, include: { _count: { select: { users: true } } } });
  if (!role) throw new NotFoundError("Role");
  if (role.isSystem) throw new BadRequestError("System roles cannot be deleted");
  if (role._count.users > 0) {
    throw new ConflictError("This role is assigned to users. Reassign them before deleting the role.");
  }

  await prisma.role.delete({ where: { id } });
  await recordAudit({ action: "role.deleted", entityType: "role", entityId: id, changes: { name: role.name }, actor, req });
}
