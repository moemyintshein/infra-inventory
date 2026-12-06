import type { Prisma, TagEntityType } from "@prisma/client";
import type { Request } from "express";
import { prisma } from "../../lib/prisma";
import { BadRequestError, NotFoundError } from "../../lib/errors";
import { recordAudit, type AuditActor } from "../../lib/audit";

export interface TagSummary {
  id: string;
  name: string;
  slug: string;
  color: string | null;
  description: string | null;
  usageCount?: number;
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 76);
}

async function uniqueSlug(name: string, excludeId?: string): Promise<string> {
  const base = slugify(name) || `tag-${Date.now()}`;
  let candidate = base;
  let suffix = 2;
  while (
    await prisma.tag.findFirst({
      where: { slug: candidate, ...(excludeId ? { id: { not: excludeId } } : {}) },
      select: { id: true },
    })
  ) {
    candidate = `${base}-${suffix}`;
    suffix += 1;
  }
  return candidate;
}

function mapTag(tag: TagSummary): TagSummary {
  return {
    id: tag.id,
    name: tag.name,
    slug: tag.slug,
    color: tag.color,
    description: tag.description,
    ...(tag.usageCount !== undefined ? { usageCount: tag.usageCount } : {}),
  };
}

export async function listTags(query: { q?: string }): Promise<TagSummary[]> {
  const rows = await prisma.tag.findMany({
    where: query.q ? { name: { contains: query.q, mode: "insensitive" } } : undefined,
    orderBy: { name: "asc" },
    take: 500,
    include: { _count: { select: { assignments: true } } },
  });
  return rows.map((row) => mapTag({ ...row, usageCount: row._count.assignments }));
}

export async function createTag(
  input: { name: string; color?: string | null; description?: string | null },
  actor: AuditActor,
  req: Request,
): Promise<TagSummary> {
  const existing = await prisma.tag.findFirst({ where: { name: { equals: input.name, mode: "insensitive" } } });
  if (existing) throw new BadRequestError("A tag with this name already exists");

  const tag = await prisma.tag.create({
    data: {
      name: input.name,
      slug: await uniqueSlug(input.name),
      color: input.color ?? null,
      description: input.description ?? null,
    },
  });
  await recordAudit({
    action: "tag.created",
    entityType: "tag",
    entityId: tag.id,
    changes: { name: tag.name, color: tag.color },
    actor,
    req,
  });
  return mapTag(tag);
}

export async function updateTag(
  id: string,
  input: { name?: string; color?: string | null; description?: string | null },
  actor: AuditActor,
  req: Request,
): Promise<TagSummary> {
  const existing = await prisma.tag.findUnique({ where: { id } });
  if (!existing) throw new NotFoundError("Tag");

  if (input.name && input.name.toLowerCase() !== existing.name.toLowerCase()) {
    const duplicate = await prisma.tag.findFirst({
      where: { name: { equals: input.name, mode: "insensitive" }, id: { not: id } },
    });
    if (duplicate) throw new BadRequestError("A tag with this name already exists");
  }

  const tag = await prisma.tag.update({
    where: { id },
    data: {
      ...(input.name !== undefined
        ? { name: input.name, slug: await uniqueSlug(input.name, id) }
        : {}),
      ...(input.color !== undefined ? { color: input.color } : {}),
      ...(input.description !== undefined ? { description: input.description } : {}),
    },
  });
  await recordAudit({
    action: "tag.updated",
    entityType: "tag",
    entityId: id,
    changes: { name: tag.name, color: tag.color, description: tag.description },
    actor,
    req,
  });
  return mapTag(tag);
}

export async function deleteTag(id: string, actor: AuditActor, req: Request): Promise<void> {
  const existing = await prisma.tag.findUnique({ where: { id }, include: { _count: { select: { assignments: true } } } });
  if (!existing) throw new NotFoundError("Tag");
  await prisma.tag.delete({ where: { id } });
  await recordAudit({
    action: "tag.deleted",
    entityType: "tag",
    entityId: id,
    changes: { name: existing.name, assignments: existing._count.assignments },
    actor,
    req,
  });
}

export async function entityExists(entityType: TagEntityType, entityId: string): Promise<boolean> {
  switch (entityType) {
    case "asset":
      return Boolean(await prisma.asset.findFirst({ where: { id: entityId, deletedAt: null }, select: { id: true } }));
    case "application":
      return Boolean(await prisma.application.findFirst({ where: { id: entityId, deletedAt: null }, select: { id: true } }));
    case "document":
      return Boolean(await prisma.document.findFirst({ where: { id: entityId, deletedAt: null }, select: { id: true } }));
    case "service":
      return Boolean(await prisma.service.findUnique({ where: { id: entityId }, select: { id: true } }));
  }
}

export async function listEntityTags(entityType: TagEntityType, entityId: string): Promise<TagSummary[]> {
  if (!(await entityExists(entityType, entityId))) throw new NotFoundError(entityType);
  const assignments = await prisma.tagAssignment.findMany({
    where: { entityType, entityId },
    include: { tag: true },
    orderBy: { tag: { name: "asc" } },
  });
  return assignments.map((assignment) => mapTag(assignment.tag));
}

export async function tagsForEntities(
  entityType: TagEntityType,
  entityIds: string[],
): Promise<Map<string, TagSummary[]>> {
  const result = new Map<string, TagSummary[]>();
  if (entityIds.length === 0) return result;
  const assignments = await prisma.tagAssignment.findMany({
    where: { entityType, entityId: { in: entityIds } },
    include: { tag: true },
    orderBy: { tag: { name: "asc" } },
  });
  for (const assignment of assignments) {
    const list = result.get(assignment.entityId) ?? [];
    list.push(mapTag(assignment.tag));
    result.set(assignment.entityId, list);
  }
  return result;
}

export async function setEntityTags(
  entityType: TagEntityType,
  entityId: string,
  tagIds: string[],
  actor: AuditActor,
  req: Request,
): Promise<TagSummary[]> {
  if (!(await entityExists(entityType, entityId))) throw new NotFoundError(entityType);

  const uniqueIds = [...new Set(tagIds)];
  const tags = await prisma.tag.findMany({ where: { id: { in: uniqueIds } }, select: { id: true } });
  if (tags.length !== uniqueIds.length) throw new BadRequestError("One or more tags no longer exist");

  await prisma.$transaction(async (tx) => {
    await tx.tagAssignment.deleteMany({ where: { entityType, entityId } });
    if (uniqueIds.length > 0) {
      await tx.tagAssignment.createMany({
        data: uniqueIds.map((tagId) => ({
          tagId,
          entityType,
          entityId,
          assignedById: actor.id,
        })),
        skipDuplicates: true,
      });
    }
    await recordAudit({
      action: "tag.assignments_changed",
      entityType,
      entityId,
      changes: { tagIds: uniqueIds },
      actor,
      req,
      tx,
    });
  });

  return listEntityTags(entityType, entityId);
}

export async function deleteTagAssignments(
  entityType: TagEntityType,
  entityId: string,
  tx?: Prisma.TransactionClient,
): Promise<void> {
  if (tx) {
    await tx.tagAssignment.deleteMany({ where: { entityType, entityId } });
    return;
  }
  await prisma.tagAssignment.deleteMany({ where: { entityType, entityId } });
}
