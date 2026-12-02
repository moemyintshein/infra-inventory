import type { Request } from "express";
import { prisma } from "../../lib/prisma";
import { AppError, ConflictError, NotFoundError, UnprocessableError } from "../../lib/errors";
import { recordAudit, type AuditActor } from "../../lib/audit";
import {
  enqueueDiscoveryJob,
  nextRunFor,
  removeDiscoveryJob,
  removeDiscoverySchedule,
  upsertDiscoverySchedule,
} from "../../lib/queue";
import { getProvider, providerTypes } from "./registry";
import { processDiscoveryJob, sourceForIntegration } from "./processor";

export interface DiscoveryJobInput {
  integrationId: string;
  mode: "full" | "incremental" | "dry_run";
}

const TERMINAL_STATUSES = ["completed", "partially_completed", "failed", "cancelled"] as const;

export async function createDiscoveryJob(input: DiscoveryJobInput, actor: AuditActor, req: Request) {
  const integration = await prisma.integration.findFirst({
    where: { id: input.integrationId, deletedAt: null },
    include: { credential: true },
  });
  if (!integration) throw new NotFoundError("Integration");
  if (!integration.isEnabled) throw new UnprocessableError("This integration is disabled");
  if (!integration.endpoint && integration.type !== "device_import") {
    throw new UnprocessableError("This integration has no endpoint configured");
  }

  // Throws a clear 422 when no provider is registered for this integration type.
  getProvider(integration.type).validate(integration);

  const active = await prisma.discoveryJob.findFirst({
    where: { integrationId: integration.id, status: { in: ["pending", "running"] } },
    select: { id: true, status: true },
  });
  if (active) {
    throw new ConflictError("A discovery job is already queued or running for this integration", active);
  }

  const job = await prisma.discoveryJob.create({
    data: {
      integrationId: integration.id,
      source: sourceForIntegration(integration.type),
      mode: input.mode,
      status: "pending",
      triggeredById: actor.id,
    },
  });

  try {
    await enqueueDiscoveryJob(job.id);
  } catch (error) {
    await prisma.discoveryJob.update({
      where: { id: job.id },
      data: {
        status: "failed",
        finishedAt: new Date(),
        errorCount: { increment: 1 },
        errorDetails: {
          message: error instanceof Error ? error.message : "The discovery queue is unavailable",
        },
      },
    });
    throw new AppError(
      503,
      "SERVICE_UNAVAILABLE",
      "The discovery queue is unavailable. Check that Redis is running and try again.",
    );
  }

  await recordAudit({
    action: "discovery.queued",
    entityType: "discovery_job",
    entityId: job.id,
    changes: { integrationId: integration.id, integration: integration.name, mode: job.mode },
    actor,
    req,
  });

  return job;
}

export async function cancelDiscoveryJob(id: string, actor: AuditActor, req: Request) {
  const job = await prisma.discoveryJob.findUnique({ where: { id } });
  if (!job) throw new NotFoundError("Discovery job");
  if (TERMINAL_STATUSES.includes(job.status as (typeof TERMINAL_STATUSES)[number])) {
    throw new ConflictError("This discovery job has already finished");
  }

  if (job.status === "pending") {
    await removeDiscoveryJob(job.id);
    const cancelled = await prisma.discoveryJob.update({
      where: { id },
      data: { status: "cancelled", finishedAt: new Date(), cancelRequestedAt: new Date() },
    });
    await recordAudit({
      action: "discovery.cancelled",
      entityType: "discovery_job",
      entityId: id,
      changes: { status: "cancelled" },
      actor,
      req,
    });
    return cancelled;
  }

  const updated = await prisma.discoveryJob.update({
    where: { id },
    data: { cancelRequestedAt: new Date() },
  });
  await recordAudit({
    action: "discovery.cancel_requested",
    entityType: "discovery_job",
    entityId: id,
    changes: { status: updated.status },
    actor,
    req,
  });
  return updated;
}

export async function listDiscoverySchedules() {
  return prisma.discoverySchedule.findMany({
    include: { integration: { select: { id: true, name: true, type: true, isEnabled: true } } },
    orderBy: { createdAt: "desc" },
  });
}

export async function createDiscoverySchedule(
  input: { integrationId: string; cronExpression: string; timezone: string; isEnabled: boolean },
  actor: AuditActor,
  req: Request,
) {
  const integration = await prisma.integration.findFirst({ where: { id: input.integrationId, deletedAt: null } });
  if (!integration) throw new NotFoundError("Integration");

  const schedule = await prisma.discoverySchedule.create({
    data: {
      integrationId: integration.id,
      cronExpression: input.cronExpression,
      timezone: input.timezone,
      isEnabled: input.isEnabled,
      createdById: actor.id,
    },
  });

  try {
    if (schedule.isEnabled) {
      const nextRunAt = await upsertDiscoverySchedule({
        scheduleId: schedule.id,
        integrationId: integration.id,
        cronExpression: schedule.cronExpression,
        timezone: schedule.timezone,
      });
      if (nextRunAt) {
        await prisma.discoverySchedule.update({ where: { id: schedule.id }, data: { nextRunAt } });
      }
    }
  } catch (error) {
    await prisma.discoverySchedule.delete({ where: { id: schedule.id } }).catch(() => undefined);
    throw new AppError(
      503,
      "SERVICE_UNAVAILABLE",
      error instanceof Error ? `Unable to register the schedule: ${error.message}` : "The discovery queue is unavailable",
    );
  }

  await recordAudit({
    action: "discovery.schedule_created",
    entityType: "discovery_schedule",
    entityId: schedule.id,
    changes: { integrationId: integration.id, cron: schedule.cronExpression, timezone: schedule.timezone },
    actor,
    req,
  });
  return getDiscoverySchedule(schedule.id);
}

export async function updateDiscoverySchedule(
  id: string,
  input: { cronExpression?: string; timezone?: string; isEnabled?: boolean },
  actor: AuditActor,
  req: Request,
) {
  const existing = await prisma.discoverySchedule.findUnique({ where: { id } });
  if (!existing) throw new NotFoundError("Discovery schedule");

  const schedule = await prisma.discoverySchedule.update({
    where: { id },
    data: {
      ...(input.cronExpression !== undefined ? { cronExpression: input.cronExpression } : {}),
      ...(input.timezone !== undefined ? { timezone: input.timezone } : {}),
      ...(input.isEnabled !== undefined ? { isEnabled: input.isEnabled } : {}),
    },
  });

  try {
    if (schedule.isEnabled) {
      const nextRunAt = await upsertDiscoverySchedule({
        scheduleId: schedule.id,
        integrationId: schedule.integrationId,
        cronExpression: schedule.cronExpression,
        timezone: schedule.timezone,
      });
      await prisma.discoverySchedule.update({ where: { id }, data: { nextRunAt } });
    } else {
      await removeDiscoverySchedule(schedule.id);
      await prisma.discoverySchedule.update({ where: { id }, data: { nextRunAt: null } });
    }
  } catch (error) {
    throw new AppError(
      503,
      "SERVICE_UNAVAILABLE",
      error instanceof Error ? `Unable to update the schedule: ${error.message}` : "The discovery queue is unavailable",
    );
  }

  await recordAudit({
    action: "discovery.schedule_updated",
    entityType: "discovery_schedule",
    entityId: id,
    changes: input,
    actor,
    req,
  });
  return getDiscoverySchedule(id);
}

export async function deleteDiscoverySchedule(id: string, actor: AuditActor, req: Request) {
  const existing = await prisma.discoverySchedule.findUnique({ where: { id } });
  if (!existing) throw new NotFoundError("Discovery schedule");
  await removeDiscoverySchedule(id);
  await prisma.discoverySchedule.delete({ where: { id } });
  await recordAudit({
    action: "discovery.schedule_deleted",
    entityType: "discovery_schedule",
    entityId: id,
    changes: { integrationId: existing.integrationId, cron: existing.cronExpression },
    actor,
    req,
  });
}

async function getDiscoverySchedule(id: string) {
  const schedule = await prisma.discoverySchedule.findUnique({
    where: { id },
    include: { integration: { select: { id: true, name: true, type: true, isEnabled: true } } },
  });
  if (!schedule) throw new NotFoundError("Discovery schedule");
  return schedule;
}

export async function runScheduledDiscovery(scheduleId: string, integrationId: string): Promise<void> {
  const schedule = await prisma.discoverySchedule.findUnique({ where: { id: scheduleId } });
  if (!schedule || !schedule.isEnabled) return;

  const integration = await prisma.integration.findFirst({
    where: { id: integrationId, deletedAt: null },
  });
  if (!integration || !integration.isEnabled) {
    await prisma.discoverySchedule.update({
      where: { id: scheduleId },
      data: { lastRunAt: new Date(), nextRunAt: await nextRunFor(scheduleId) },
    });
    return;
  }

  const active = await prisma.discoveryJob.findFirst({
    where: { integrationId, status: { in: ["pending", "running"] } },
    select: { id: true },
  });

  if (!active) {
    const job = await prisma.discoveryJob.create({
      data: {
        integrationId,
        source: sourceForIntegration(integration.type),
        mode: "full",
        status: "pending",
      },
    });
    await recordAudit({
      action: "discovery.scheduled_run",
      entityType: "discovery_job",
      entityId: job.id,
      changes: { integrationId, scheduleId },
    });
    await processDiscoveryJob(job.id);
  }

  await prisma.discoverySchedule.update({
    where: { id: scheduleId },
    data: { lastRunAt: new Date(), nextRunAt: await nextRunFor(scheduleId) },
  });
}

export async function listSupportedProviders() {
  return providerTypes();
}
