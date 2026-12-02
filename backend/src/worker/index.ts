import http from "node:http";
import { Worker } from "bullmq";
import { prisma } from "../lib/prisma";
import { env } from "../config/env";
import { logger } from "../lib/logger";
import { closeRedis, queueConnectionOptions } from "../lib/redis";
import { DISCOVERY_QUEUE_NAME, closeDiscoveryQueue, syncDiscoverySchedules, type DiscoveryQueueData } from "../lib/queue";
import { processDiscoveryJob } from "../modules/discovery/processor";
import { runScheduledDiscovery } from "../modules/discovery/discovery.service";

/**
 * BullMQ discovery worker.
 *
 * The HTTP process only validates and enqueues jobs. Provider work runs here so
 * a slow vCenter/AWX/storage API can never block API requests.
 */
async function main(): Promise<void> {
  const port = Number(process.env.WORKER_PORT ?? 4001);

  const worker = new Worker<DiscoveryQueueData>(
    DISCOVERY_QUEUE_NAME,
    async (job) => {
      if (job.data.kind === "scheduled") {
        await runScheduledDiscovery(job.data.scheduleId, job.data.integrationId);
        return;
      }
      await processDiscoveryJob(job.data.discoveryJobId);
    },
    {
      connection: queueConnectionOptions(),
      concurrency: env.DISCOVERY_CONCURRENCY,
    },
  );

  const enabledSchedules = await prisma.discoverySchedule.findMany({
    where: { isEnabled: true },
    select: { id: true, integrationId: true, cronExpression: true, timezone: true },
  });
  await syncDiscoverySchedules(enabledSchedules).catch((error) =>
    logger.warn({ err: error }, "Unable to synchronise discovery schedules at startup"),
  );

  worker.on("completed", (job) => {
    logger.info({ jobId: job.id, data: job.data }, "Discovery queue job completed");
  });
  worker.on("failed", (job, error) => {
    logger.error({ jobId: job?.id, data: job?.data, err: error }, "Discovery queue job failed");
  });
  worker.on("error", (error) => {
    logger.error({ err: error }, "Discovery worker error");
  });

  const server = http.createServer((req, res) => {
    if (req.url === "/healthz" || req.url === "/readyz") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ status: "ok", service: "infravault-worker", uptime: Math.round(process.uptime()) }));
      return;
    }
    res.writeHead(404, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: "not found" }));
  });

  server.listen(port, () => {
    logger.info({ port, concurrency: env.DISCOVERY_CONCURRENCY }, "Infra Inventory System discovery worker started");
  });

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, "Discovery worker shutting down");
    const timeout = setTimeout(() => process.exit(1), 15_000);
    timeout.unref();
    await worker.close().catch(() => undefined);
    await closeDiscoveryQueue();
    server.close(async () => {
      await prisma.$disconnect().catch(() => undefined);
      await closeRedis();
      clearTimeout(timeout);
      process.exit(0);
    });
  };

  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("unhandledRejection", (reason) => logger.error({ err: reason }, "Unhandled rejection in worker"));
}

main().catch((error) => {
  logger.fatal({ err: error }, "Discovery worker failed to start");
  process.exit(1);
});
