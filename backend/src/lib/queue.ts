import { Queue } from "bullmq";
import { env } from "../config/env";
import { queueConnectionOptions } from "./redis";

export const DISCOVERY_QUEUE_NAME = `${env.QUEUE_PREFIX}.discovery`;
export const MAINTENANCE_QUEUE_NAME = `${env.QUEUE_PREFIX}.maintenance`;
export const RETENTION_SCHEDULE_ID = "retention-purge";

export type DiscoveryQueueData =
  | { kind: "run"; discoveryJobId: string }
  | { kind: "scheduled"; scheduleId: string; integrationId: string };

export type MaintenanceQueueData = { kind: "retention-purge" };

let discoveryQueue: Queue<DiscoveryQueueData> | null = null;
let maintenanceQueue: Queue<MaintenanceQueueData> | null = null;

export function getDiscoveryQueue(): Queue<DiscoveryQueueData> {
  if (!discoveryQueue) {
    discoveryQueue = new Queue<DiscoveryQueueData>(DISCOVERY_QUEUE_NAME, {
      connection: queueConnectionOptions(),
      defaultJobOptions: {
        attempts: 1,
        removeOnComplete: 1000,
        removeOnFail: 1000,
      },
    });
  }
  return discoveryQueue;
}

export async function enqueueDiscoveryJob(discoveryJobId: string) {
  return getDiscoveryQueue().add(
    "run",
    { kind: "run", discoveryJobId },
    {
      jobId: discoveryJobId,
      attempts: 1,
      removeOnComplete: 1000,
      removeOnFail: 1000,
    },
  );
}

export async function removeDiscoveryJob(discoveryJobId: string): Promise<void> {
  const job = await getDiscoveryQueue().getJob(discoveryJobId);
  if (!job) return;
  await job.remove().catch(() => undefined);
}

export async function upsertDiscoverySchedule(input: {
  scheduleId: string;
  integrationId: string;
  cronExpression: string;
  timezone: string;
}): Promise<Date | null> {
  const queue = getDiscoveryQueue();
  await queue.upsertJobScheduler(
    input.scheduleId,
    { pattern: input.cronExpression, tz: input.timezone },
    {
      name: "scheduled",
      data: { kind: "scheduled", scheduleId: input.scheduleId, integrationId: input.integrationId },
      opts: { removeOnComplete: 100, removeOnFail: 100 },
    },
  );
  return nextRunFor(input.scheduleId);
}

export async function removeDiscoverySchedule(scheduleId: string): Promise<void> {
  await getDiscoveryQueue().removeJobScheduler(scheduleId).catch(() => false);
}

export async function nextRunFor(scheduleId: string): Promise<Date | null> {
  const schedulers = await getDiscoveryQueue().getJobSchedulers(0, -1, true);
  const scheduler = schedulers.find((item) => item.key === scheduleId);
  return scheduler?.next ? new Date(scheduler.next) : null;
}

export async function syncDiscoverySchedules(
  schedules: Array<{ id: string; integrationId: string; cronExpression: string; timezone: string }>,
): Promise<void> {
  for (const schedule of schedules) {
    await upsertDiscoverySchedule({
      scheduleId: schedule.id,
      integrationId: schedule.integrationId,
      cronExpression: schedule.cronExpression,
      timezone: schedule.timezone,
    });
  }
}

export function getMaintenanceQueue(): Queue<MaintenanceQueueData> {
  if (!maintenanceQueue) {
    maintenanceQueue = new Queue<MaintenanceQueueData>(MAINTENANCE_QUEUE_NAME, {
      connection: queueConnectionOptions(),
      defaultJobOptions: {
        attempts: 1,
        removeOnComplete: 100,
        removeOnFail: 100,
      },
    });
  }
  return maintenanceQueue;
}

/**
 * Registers or removes the daily retention purge job. The worker also checks
 * the setting at execution time, so a missed sync can never purge when the
 * feature is disabled.
 */
export async function syncRetentionSchedule(enabled: boolean): Promise<void> {
  const queue = getMaintenanceQueue();
  if (!enabled) {
    await queue.removeJobScheduler(RETENTION_SCHEDULE_ID).catch(() => false);
    return;
  }

  await queue.upsertJobScheduler(
    RETENTION_SCHEDULE_ID,
    { pattern: "0 3 * * *", tz: "UTC" },
    {
      name: "retention-purge",
      data: { kind: "retention-purge" },
      opts: { removeOnComplete: 50, removeOnFail: 50 },
    },
  );
}

export async function closeMaintenanceQueue(): Promise<void> {
  if (!maintenanceQueue) return;
  await maintenanceQueue.close().catch(() => undefined);
  maintenanceQueue = null;
}

export async function closeDiscoveryQueue(): Promise<void> {
  if (!discoveryQueue) return;
  await discoveryQueue.close().catch(() => undefined);
  discoveryQueue = null;
}

export async function closeQueues(): Promise<void> {
  await Promise.all([closeDiscoveryQueue(), closeMaintenanceQueue()]);
}
