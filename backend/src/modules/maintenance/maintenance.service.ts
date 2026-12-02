import type { Prisma } from "@prisma/client";
import type { Request } from "express";
import { buildMeta, type ListMeta } from "@infravault/shared";
import { prisma } from "../../lib/prisma";
import { NotFoundError } from "../../lib/errors";
import { recordAudit, type AuditActor } from "../../lib/audit";
import { buildOrderBy, contains, type OrderBy } from "../../lib/query";
import { relativeStoredPath, removeStoredFile } from "../../lib/uploads";

const maintenanceInclude = {
  asset: { select: { id: true, hostname: true, displayName: true, assetType: { select: { name: true } } } },
  createdBy: { select: { id: true, email: true } },
  attachments: true,
} satisfies Prisma.MaintenanceRecordInclude;

export interface MaintenanceFilters {
  page: number;
  pageSize: number;
  sort?: string;
  q?: string;
  assetId?: string;
  type?: string;
  result?: string;
  from?: string;
  to?: string;
  upcoming?: boolean;
}

const SORTABLE = ["startTime", "endTime", "title", "type", "result", "createdAt"];

export async function listMaintenance(filters: MaintenanceFilters): Promise<{ items: unknown[]; meta: ListMeta }> {
  const now = new Date();
  const where: Prisma.MaintenanceRecordWhereInput = {
    deletedAt: null,
    ...(filters.assetId ? { assetId: filters.assetId } : {}),
    ...(filters.type ? { type: filters.type as never } : {}),
    ...(filters.result ? { result: filters.result as never } : {}),
    ...(filters.from ? { startTime: { gte: new Date(filters.from) } } : {}),
    ...(filters.to ? { endTime: { lte: new Date(filters.to) } } : {}),
    ...(filters.upcoming ? { startTime: { gte: now } } : {}),
    ...(filters.q
      ? {
          OR: [
            { title: contains(filters.q) },
            { description: contains(filters.q) },
            { performedBy: contains(filters.q) },
            { asset: { hostname: contains(filters.q) } },
          ],
        }
      : {}),
  };

  const orderBy: OrderBy = buildOrderBy(filters.sort, SORTABLE, filters.upcoming ? { startTime: "asc" } : { startTime: "desc" });
  const [total, items] = await prisma.$transaction([
    prisma.maintenanceRecord.count({ where }),
    prisma.maintenanceRecord.findMany({
      where,
      include: maintenanceInclude,
      orderBy,
      skip: (filters.page - 1) * filters.pageSize,
      take: filters.pageSize,
    }),
  ]);
  return { items, meta: buildMeta(total, filters.page, filters.pageSize) };
}

export async function getMaintenance(id: string) {
  const record = await prisma.maintenanceRecord.findFirst({
    where: { id, deletedAt: null },
    include: { ...maintenanceInclude, asset: { select: { id: true, hostname: true, displayName: true, primaryIp: true, assetType: { select: { name: true } } } } },
  });
  if (!record) throw new NotFoundError("Maintenance record");
  return record;
}

export async function createMaintenance(input: Record<string, unknown>, actor: AuditActor, req: Request) {
  const asset = await prisma.asset.findFirst({ where: { id: input.assetId as string, deletedAt: null } });
  if (!asset) throw new NotFoundError("Asset");

  const record = await prisma.maintenanceRecord.create({
    data: {
      assetId: asset.id,
      title: input.title as string,
      description: (input.description as string) ?? null,
      type: (input.type as never) ?? "preventive",
      startTime: input.startTime as Date,
      endTime: (input.endTime as Date | undefined) ?? null,
      performedBy: (input.performedBy as string) ?? null,
      result: (input.result as never) ?? "pending",
      remarks: (input.remarks as string) ?? null,
      createdById: actor.id,
    },
    include: maintenanceInclude,
  });
  await recordAudit({
    action: "maintenance.created",
    entityType: "maintenance",
    entityId: record.id,
    changes: { assetId: asset.id, title: record.title, type: record.type },
    actor,
    req,
  });
  return record;
}

export async function updateMaintenance(id: string, input: Record<string, unknown>, actor: AuditActor, req: Request) {
  const existing = await prisma.maintenanceRecord.findFirst({ where: { id, deletedAt: null } });
  if (!existing) throw new NotFoundError("Maintenance record");

  const record = await prisma.maintenanceRecord.update({
    where: { id },
    data: {
      ...(input.title !== undefined ? { title: input.title as string } : {}),
      ...(input.description !== undefined ? { description: (input.description as string) ?? null } : {}),
      ...(input.type !== undefined ? { type: input.type as never } : {}),
      ...(input.startTime !== undefined ? { startTime: input.startTime as Date } : {}),
      ...(input.endTime !== undefined ? { endTime: (input.endTime as Date) ?? null } : {}),
      ...(input.performedBy !== undefined ? { performedBy: (input.performedBy as string) ?? null } : {}),
      ...(input.result !== undefined ? { result: input.result as never } : {}),
      ...(input.remarks !== undefined ? { remarks: (input.remarks as string) ?? null } : {}),
    },
    include: maintenanceInclude,
  });
  await recordAudit({ action: "maintenance.updated", entityType: "maintenance", entityId: id, changes: input, actor, req });
  return record;
}

export async function deleteMaintenance(id: string, actor: AuditActor, req: Request) {
  const existing = await prisma.maintenanceRecord.findFirst({ where: { id, deletedAt: null } });
  if (!existing) throw new NotFoundError("Maintenance record");
  await prisma.maintenanceRecord.update({ where: { id }, data: { deletedAt: new Date() } });
  await recordAudit({ action: "maintenance.deleted", entityType: "maintenance", entityId: id, changes: { title: existing.title }, actor, req });
}

export async function addAttachment(maintenanceId: string, file: Express.Multer.File, actor: AuditActor, req: Request) {
  const record = await prisma.maintenanceRecord.findFirst({ where: { id: maintenanceId, deletedAt: null } });
  if (!record) throw new NotFoundError("Maintenance record");
  const attachment = await prisma.maintenanceAttachment.create({
    data: {
      maintenanceId,
      filename: file.originalname.slice(0, 255),
      mimeType: file.mimetype,
      sizeBytes: file.size,
      storagePath: relativeStoredPath(file.path),
    },
  });
  await recordAudit({
    action: "maintenance.attachment_added",
    entityType: "maintenance",
    entityId: maintenanceId,
    changes: { filename: attachment.filename },
    actor,
    req,
  });
  return attachment;
}

export async function getAttachment(maintenanceId: string, attachmentId: string) {
  const attachment = await prisma.maintenanceAttachment.findFirst({ where: { id: attachmentId, maintenanceId } });
  if (!attachment) throw new NotFoundError("Attachment");
  return attachment;
}

export async function deleteAttachment(maintenanceId: string, attachmentId: string, actor: AuditActor, req: Request) {
  const attachment = await prisma.maintenanceAttachment.findFirst({ where: { id: attachmentId, maintenanceId } });
  if (!attachment) throw new NotFoundError("Attachment");
  await prisma.maintenanceAttachment.delete({ where: { id: attachmentId } });
  removeStoredFile(attachment.storagePath);
  await recordAudit({
    action: "maintenance.attachment_removed",
    entityType: "maintenance",
    entityId: maintenanceId,
    changes: { filename: attachment.filename },
    actor,
    req,
  });
}
