import type { Prisma } from "@prisma/client";
import type { Request } from "express";
import { buildMeta, type ListMeta } from "@infravault/shared";
import { prisma } from "../../lib/prisma";
import { NotFoundError } from "../../lib/errors";
import { recordAudit, type AuditActor } from "../../lib/audit";
import { buildOrderBy, contains, type OrderBy } from "../../lib/query";
import { relativeStoredPath, removeStoredFile } from "../../lib/uploads";

function slugify(title: string): string {
  return title
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 240);
}

async function uniqueSlug(title: string, excludeId?: string): Promise<string> {
  const base = slugify(title) || `document-${Date.now()}`;
  let candidate = base;
  let suffix = 2;
  // Soft-deleted documents do not block a slug (partial unique index), so only
  // active rows are considered here.
  while (
    await prisma.document.findFirst({
      where: { slug: candidate, deletedAt: null, ...(excludeId ? { id: { not: excludeId } } : {}) },
      select: { id: true },
    })
  ) {
    candidate = `${base}-${suffix}`;
    suffix += 1;
  }
  return candidate;
}

const documentListInclude = {
  owner: { select: { id: true, email: true, firstName: true, lastName: true } },
  environment: { select: { id: true, name: true } },
  relatedAsset: { select: { id: true, hostname: true, displayName: true } },
  _count: { select: { versions: true, attachments: true } },
} satisfies Prisma.DocumentInclude;

export interface DocumentFilters {
  page: number;
  pageSize: number;
  sort?: string;
  q?: string;
  category?: string;
  tag?: string;
  environmentId?: string;
  relatedAssetId?: string;
  ownerId?: string;
}

const SORTABLE = ["title", "category", "updatedAt", "createdAt", "version"];

export async function listDocuments(filters: DocumentFilters): Promise<{ items: unknown[]; meta: ListMeta }> {
  const where: Prisma.DocumentWhereInput = {
    deletedAt: null,
    ...(filters.category ? { category: filters.category as never } : {}),
    ...(filters.tag ? { tags: { has: filters.tag } } : {}),
    ...(filters.environmentId ? { environmentId: filters.environmentId } : {}),
    ...(filters.relatedAssetId ? { relatedAssetId: filters.relatedAssetId } : {}),
    ...(filters.ownerId ? { ownerId: filters.ownerId } : {}),
    ...(filters.q ? { OR: [{ title: contains(filters.q) }, { content: contains(filters.q) }, { tags: { has: filters.q } }] } : {}),
  };

  const orderBy: OrderBy = buildOrderBy(filters.sort, SORTABLE, { updatedAt: "desc" });
  const [total, items] = await prisma.$transaction([
    prisma.document.count({ where }),
    prisma.document.findMany({
      where,
      include: documentListInclude,
      orderBy,
      skip: (filters.page - 1) * filters.pageSize,
      take: filters.pageSize,
    }),
  ]);
  return { items, meta: buildMeta(total, filters.page, filters.pageSize) };
}

export async function getDocument(id: string) {
  const document = await prisma.document.findFirst({
    where: { id, deletedAt: null },
    include: {
      ...documentListInclude,
      versions: {
        orderBy: { version: "desc" },
        include: { createdBy: { select: { id: true, email: true } } },
        take: 50,
      },
      attachments: { orderBy: { createdAt: "desc" } },
      relatedAsset: { select: { id: true, hostname: true, displayName: true } },
    },
  });
  if (!document) throw new NotFoundError("Document");
  return document;
}

export async function createDocument(input: Record<string, unknown>, actor: AuditActor, req: Request) {
  const title = input.title as string;
  const slug = await uniqueSlug(title);
  const content = (input.content as string) ?? "";

  const document = await prisma.$transaction(async (tx) => {
    const created = await tx.document.create({
      data: {
        title,
        slug,
        category: (input.category as never) ?? "other",
        content,
        tags: (input.tags as string[]) ?? [],
        relatedAssetId: (input.relatedAssetId as string | null) ?? null,
        environmentId: (input.environmentId as string | null) ?? null,
        ownerId: actor.id,
        isPublic: (input.isPublic as boolean) ?? false,
        version: 1,
        versions: {
          create: {
            version: 1,
            title,
            content,
            changeNote: (input.changeNote as string) ?? "Initial version",
            createdById: actor.id,
          },
        },
      },
      include: documentListInclude,
    });
    await recordAudit({ action: "document.created", entityType: "document", entityId: created.id, changes: { title: created.title }, actor, req, tx });
    return created;
  });

  return document;
}

export async function updateDocument(id: string, input: Record<string, unknown>, actor: AuditActor, req: Request) {
  const existing = await prisma.document.findFirst({ where: { id, deletedAt: null } });
  if (!existing) throw new NotFoundError("Document");

  const nextVersion = existing.version + 1;
  const title = (input.title as string | undefined) ?? existing.title;
  const content = (input.content as string | undefined) ?? existing.content;

  const updated = await prisma.$transaction(async (tx) => {
    const document = await tx.document.update({
      where: { id },
      data: {
        ...(input.title !== undefined ? { title, slug: await uniqueSlug(title, id) } : {}),
        ...(input.category !== undefined ? { category: input.category as never } : {}),
        ...(input.content !== undefined ? { content } : {}),
        ...(input.tags !== undefined ? { tags: input.tags as string[] } : {}),
        ...(input.relatedAssetId !== undefined ? { relatedAssetId: input.relatedAssetId as string | null } : {}),
        ...(input.environmentId !== undefined ? { environmentId: input.environmentId as string | null } : {}),
        ...(input.isPublic !== undefined ? { isPublic: input.isPublic as boolean } : {}),
        version: nextVersion,
        versions: {
          create: {
            version: nextVersion,
            title,
            content,
            changeNote: (input.changeNote as string) ?? null,
            createdById: actor.id,
          },
        },
      },
      include: documentListInclude,
    });
    await recordAudit({
      action: "document.updated",
      entityType: "document",
      entityId: id,
      changes: { version: nextVersion, fields: Object.keys(input) },
      actor,
      req,
      tx,
    });
    return document;
  });

  return updated;
}

export async function deleteDocument(id: string, actor: AuditActor, req: Request) {
  const existing = await prisma.document.findFirst({ where: { id, deletedAt: null } });
  if (!existing) throw new NotFoundError("Document");
  await prisma.document.update({ where: { id }, data: { deletedAt: new Date() } });
  await recordAudit({ action: "document.deleted", entityType: "document", entityId: id, changes: { title: existing.title }, actor, req });
}

export async function listVersions(documentId: string) {
  return prisma.documentVersion.findMany({
    where: { documentId },
    include: { createdBy: { select: { id: true, email: true } } },
    orderBy: { version: "desc" },
  });
}

export async function addAttachment(
  documentId: string,
  file: Express.Multer.File,
  actor: AuditActor,
  req: Request,
) {
  const document = await prisma.document.findFirst({ where: { id: documentId, deletedAt: null } });
  if (!document) throw new NotFoundError("Document");

  const attachment = await prisma.documentAttachment.create({
    data: {
      documentId,
      filename: file.originalname.slice(0, 255),
      mimeType: file.mimetype,
      sizeBytes: file.size,
      storagePath: relativeStoredPath(file.path),
      uploadedById: actor.id,
    },
  });
  await recordAudit({
    action: "document.attachment_added",
    entityType: "document",
    entityId: documentId,
    changes: { filename: attachment.filename },
    actor,
    req,
  });
  return attachment;
}

export async function deleteAttachment(documentId: string, attachmentId: string, actor: AuditActor, req: Request) {
  const attachment = await prisma.documentAttachment.findFirst({ where: { id: attachmentId, documentId } });
  if (!attachment) throw new NotFoundError("Attachment");
  await prisma.documentAttachment.delete({ where: { id: attachmentId } });
  removeStoredFile(attachment.storagePath);
  await recordAudit({
    action: "document.attachment_removed",
    entityType: "document",
    entityId: documentId,
    changes: { filename: attachment.filename },
    actor,
    req,
  });
}

export async function getAttachment(documentId: string, attachmentId: string) {
  const attachment = await prisma.documentAttachment.findFirst({ where: { id: attachmentId, documentId } });
  if (!attachment) throw new NotFoundError("Attachment");
  return attachment;
}

export async function listDocumentTags(): Promise<string[]> {
  const rows = await prisma.document.findMany({ where: { deletedAt: null }, select: { tags: true } });
  const tags = new Set<string>();
  for (const row of rows) for (const tag of row.tags) tags.add(tag);
  return [...tags].sort();
}

export { slugify };
