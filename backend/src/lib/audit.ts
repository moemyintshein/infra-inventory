import type { Request } from "express";
import { prisma, type Tx } from "./prisma";
import { logger } from "./logger";

export interface AuditActor {
  id: string;
  email: string;
}

export interface AuditInput {
  action: string;
  entityType: string;
  entityId?: string | null;
  changes?: unknown;
  actor?: AuditActor | null;
  req?: Request;
  tx?: Tx;
}

/**
 * Writes an audit record. Auditing must never break the business operation, so
 * failures are logged instead of propagated (except inside a caller-managed
 * transaction, where the write still participates in the transaction).
 */
export async function recordAudit(input: AuditInput): Promise<void> {
  const data = {
    actorId: input.actor?.id ?? null,
    actorEmail: input.actor?.email ?? null,
    action: input.action,
    entityType: input.entityType,
    entityId: input.entityId ?? null,
    changes: (input.changes as object | undefined) ?? undefined,
    ipAddress: requestIp(input.req),
    userAgent: input.req?.get("user-agent")?.slice(0, 500) ?? null,
  };

  try {
    if (input.tx) {
      await input.tx.auditLog.create({ data });
    } else {
      await prisma.auditLog.create({ data });
    }
  } catch (error) {
    if (input.tx) throw error;
    logger.error({ err: error, action: input.action, entityType: input.entityType }, "Failed to write audit log");
  }
}

export function requestIp(req?: Request): string | null {
  if (!req) return null;
  const forwarded = req.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0]!.trim().slice(0, 64);
  return req.ip?.slice(0, 64) ?? null;
}

/**
 * Produces a shallow diff limited to the given fields, suitable for audit logs.
 * Only changed values are included.
 */
export function diffFields<T extends Record<string, unknown>>(
  before: T | null | undefined,
  after: T,
  fields: string[],
): Record<string, { from: unknown; to: unknown }> {
  const changes: Record<string, { from: unknown; to: unknown }> = {};
  for (const field of fields) {
    const previous = before ? before[field] : undefined;
    const next = after[field];
    if (JSON.stringify(previous ?? null) !== JSON.stringify(next ?? null)) {
      changes[field] = { from: previous ?? null, to: next ?? null };
    }
  }
  return changes;
}
