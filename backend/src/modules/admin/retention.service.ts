import type { Prisma } from "@prisma/client";
import type { Request } from "express";
import { prisma } from "../../lib/prisma";
import { logger } from "../../lib/logger";
import { recordAudit, type AuditActor } from "../../lib/audit";
import { getSettings } from "../../lib/settings";
import { removeStoredFile } from "../../lib/uploads";

export interface RetentionPreview {
  cutoff: string;
  retentionDays: number;
  includeArchived: boolean;
  total: number;
  byStatus: Array<{ status: string; count: number }>;
  byType: Array<{ assetTypeId: string; assetType: string; count: number }>;
  sample: Array<{
    id: string;
    hostname: string;
    assetTag: string | null;
    status: string;
    archivedAt: string | null;
    deletedAt: string | null;
    assetType: string;
  }>;
}

export interface RetentionPurgeResult {
  cutoff: string;
  retentionDays: number;
  includeArchived: boolean;
  dryRun: boolean;
  purged: number;
  skipped: number;
  errors: Array<{ assetId: string; message: string }>;
}

export function retentionCutoff(days: number): Date {
  return new Date(Date.now() - days * 86_400_000);
}

function retentionWhere(cutoff: Date, includeArchived: boolean): Prisma.AssetWhereInput {
  const conditions: Prisma.AssetWhereInput[] = [
    { deletedAt: { not: null, lt: cutoff } },
  ];

  if (includeArchived) {
    conditions.push({
      status: "archived",
      archivedAt: { not: null, lt: cutoff },
      deletedAt: null,
    });
  }

  return { OR: conditions };
}

export async function getRetentionPreview(includeArchived: boolean): Promise<RetentionPreview> {
  const settings = await getSettings();
  const cutoff = retentionCutoff(settings.archivedAssetsRetentionDays);
  const where = retentionWhere(cutoff, includeArchived);

  const [total, byStatus, byType, sample] = await Promise.all([
    prisma.asset.count({ where }),
    prisma.asset.groupBy({ by: ["status"], where, _count: { _all: true } }),
    prisma.asset.groupBy({ by: ["assetTypeId"], where, _count: { _all: true } }),
    prisma.asset.findMany({
      where,
      take: 20,
      orderBy: [{ archivedAt: "asc" }, { deletedAt: "asc" }],
      select: {
        id: true,
        hostname: true,
        assetTag: true,
        status: true,
        archivedAt: true,
        deletedAt: true,
        assetType: { select: { name: true } },
      },
    }),
  ]);

  const assetTypes = await prisma.assetType.findMany({
    where: { id: { in: byType.map((row) => row.assetTypeId) } },
    select: { id: true, name: true },
  });
  const typeNames = new Map(assetTypes.map((type) => [type.id, type.name]));

  return {
    cutoff: cutoff.toISOString(),
    retentionDays: settings.archivedAssetsRetentionDays,
    includeArchived,
    total,
    byStatus: byStatus.map((row) => ({ status: row.status, count: row._count._all })),
    byType: byType.map((row) => ({
      assetTypeId: row.assetTypeId,
      assetType: typeNames.get(row.assetTypeId) ?? "Unknown",
      count: row._count._all,
    })),
    sample: sample.map((asset) => ({
      id: asset.id,
      hostname: asset.hostname,
      assetTag: asset.assetTag,
      status: asset.status,
      archivedAt: asset.archivedAt?.toISOString() ?? null,
      deletedAt: asset.deletedAt?.toISOString() ?? null,
      assetType: asset.assetType.name,
    })),
  };
}

export async function purgeRetention(input: {
  includeArchived: boolean;
  dryRun: boolean;
  limit: number;
  actor: AuditActor | null;
  req?: Request;
}): Promise<RetentionPurgeResult> {
  const settings = await getSettings();
  const cutoff = retentionCutoff(settings.archivedAssetsRetentionDays);
  const includeArchived = input.includeArchived;
  const where = retentionWhere(cutoff, includeArchived);

  if (input.dryRun) {
    const preview = await getRetentionPreview(includeArchived);
    return {
      cutoff: preview.cutoff,
      retentionDays: preview.retentionDays,
      includeArchived,
      dryRun: true,
      purged: 0,
      skipped: preview.total,
      errors: [],
    };
  }

  const assets = await prisma.asset.findMany({
    where,
    take: input.limit,
    orderBy: [{ archivedAt: "asc" }, { deletedAt: "asc" }],
    select: {
      id: true,
      hostname: true,
      assetTag: true,
      status: true,
      archivedAt: true,
      deletedAt: true,
      maintenanceRecords: {
        select: { id: true, attachments: { select: { storagePath: true } } },
      },
      attachments: { select: { storagePath: true } },
    },
  });

  let purged = 0;
  const errors: Array<{ assetId: string; message: string }> = [];
  const storagePaths: string[] = [];

  for (const asset of assets) {
    try {
      await prisma.$transaction(async (tx) => {
        // Tag assignments are polymorphic and have no database foreign key to
        // assets, so they must be removed explicitly before a hard purge.
        await tx.tagAssignment.deleteMany({ where: { entityType: "asset", entityId: asset.id } });
        await tx.asset.delete({ where: { id: asset.id } });
        await recordAudit({
          action: "asset.purged",
          entityType: "asset",
          entityId: asset.id,
          changes: {
            hostname: asset.hostname,
            assetTag: asset.assetTag,
            status: asset.status,
            archivedAt: asset.archivedAt?.toISOString() ?? null,
            deletedAt: asset.deletedAt?.toISOString() ?? null,
            retentionDays: settings.archivedAssetsRetentionDays,
          },
          actor: input.actor,
          req: input.req,
          tx,
        });
      });
      purged += 1;
      for (const record of asset.maintenanceRecords) {
        for (const attachment of record.attachments) {
          storagePaths.push(attachment.storagePath);
        }
      }
      for (const attachment of asset.attachments) {
        storagePaths.push(attachment.storagePath);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown purge error";
      errors.push({ assetId: asset.id, message });
      logger.warn({ err: error, assetId: asset.id }, "Retention purge failed for asset");
    }
  }

  // Remove files only after the database transaction committed. A failed file
  // removal leaves an orphaned upload, which is safer than deleting a file for
  // a row that still exists.
  for (const storagePath of storagePaths) {
    removeStoredFile(storagePath);
  }

  if (purged > 0 || errors.length > 0) {
    await prisma.notification
      .create({
        data: {
          type: "retention",
          level: errors.length > 0 ? "warning" : "info",
          title: "Retention purge completed",
          message: `${purged} asset(s) permanently purged${errors.length ? `, ${errors.length} failed` : ""}.`,
          link: "/administration?tab=retention",
        },
      })
      .catch((error) => logger.warn({ err: error }, "Failed to create retention notification"));
  }

  return {
    cutoff: cutoff.toISOString(),
    retentionDays: settings.archivedAssetsRetentionDays,
    includeArchived,
    dryRun: false,
    purged,
    skipped: Math.max(0, assets.length - purged),
    errors,
  };
}
