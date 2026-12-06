import type { Request } from "express";
import { prisma } from "../../lib/prisma";
import { NotFoundError } from "../../lib/errors";
import { recordAudit, type AuditActor } from "../../lib/audit";
import { relativeStoredPath, removeStoredFile } from "../../lib/uploads";

export interface AssetAttachmentRow {
  id: string;
  assetId: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  storagePath: string;
  uploadedById: string | null;
  createdAt: Date;
  uploadedBy?: { id: string; email: string; firstName: string; lastName: string } | null;
}

async function requireAsset(assetId: string) {
  const asset = await prisma.asset.findFirst({ where: { id: assetId, deletedAt: null }, select: { id: true } });
  if (!asset) throw new NotFoundError("Asset");
}

export async function listAssetAttachments(assetId: string): Promise<AssetAttachmentRow[]> {
  await requireAsset(assetId);
  return prisma.assetAttachment.findMany({
    where: { assetId, deletedAt: null },
    orderBy: { createdAt: "desc" },
    include: { uploadedBy: { select: { id: true, email: true, firstName: true, lastName: true } } },
  });
}

export async function addAssetAttachment(
  assetId: string,
  file: Express.Multer.File,
  actor: AuditActor,
  req: Request,
): Promise<AssetAttachmentRow> {
  await requireAsset(assetId);
  const attachment = await prisma.assetAttachment.create({
    data: {
      assetId,
      filename: file.originalname.slice(0, 255),
      mimeType: file.mimetype.slice(0, 150),
      sizeBytes: file.size,
      storagePath: relativeStoredPath(file.path),
      uploadedById: actor.id,
    },
    include: { uploadedBy: { select: { id: true, email: true, firstName: true, lastName: true } } },
  });
  await recordAudit({
    action: "asset.attachment_added",
    entityType: "asset",
    entityId: assetId,
    changes: { filename: attachment.filename, sizeBytes: attachment.sizeBytes },
    actor,
    req,
  });
  return attachment;
}

export async function getAssetAttachment(assetId: string, attachmentId: string) {
  const attachment = await prisma.assetAttachment.findFirst({
    where: { id: attachmentId, assetId, deletedAt: null },
  });
  if (!attachment) throw new NotFoundError("Attachment");
  return attachment;
}

export async function deleteAssetAttachment(
  assetId: string,
  attachmentId: string,
  actor: AuditActor,
  req: Request,
): Promise<void> {
  const attachment = await getAssetAttachment(assetId, attachmentId);
  await prisma.assetAttachment.update({ where: { id: attachment.id }, data: { deletedAt: new Date() } });
  await recordAudit({
    action: "asset.attachment_deleted",
    entityType: "asset",
    entityId: assetId,
    changes: { filename: attachment.filename, attachmentId: attachment.id },
    actor,
    req,
  });
  removeStoredFile(attachment.storagePath);
}
