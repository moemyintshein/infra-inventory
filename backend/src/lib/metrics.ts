import type { NextFunction, Request, Response } from "express";
import { Counter, Gauge, Histogram, Registry, collectDefaultMetrics } from "prom-client";
import { env } from "../config/env";
import { prisma } from "./prisma";
import { redisPing } from "./redis";
import { getDiscoveryQueue, getMaintenanceQueue, DISCOVERY_QUEUE_NAME, MAINTENANCE_QUEUE_NAME } from "./queue";

export const registry = new Registry();

collectDefaultMetrics({ register: registry, prefix: "infravault_" });

const httpRequestsTotal = new Counter({
  name: "http_requests_total",
  help: "Total number of HTTP requests handled by the API",
  labelNames: ["method", "route", "status"],
  registers: [registry],
});

const httpRequestDuration = new Histogram({
  name: "http_request_duration_seconds",
  help: "HTTP request duration in seconds",
  labelNames: ["method", "route", "status"],
  buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
  registers: [registry],
});

const httpRequestsInFlight = new Gauge({
  name: "http_requests_in_flight",
  help: "Number of HTTP requests currently being handled",
  registers: [registry],
});

const queueJobs = new Gauge({
  name: "queue_jobs",
  help: "Number of BullMQ jobs by queue and state",
  labelNames: ["queue", "state"],
  registers: [registry],
});

const discoveryJobs = new Gauge({
  name: "discovery_jobs",
  help: "Number of discovery jobs created in the last 24 hours by status",
  labelNames: ["status"],
  registers: [registry],
});

const dependencyUp = new Gauge({
  name: "dependency_up",
  help: "Whether a critical dependency is reachable (1 up, 0 down)",
  labelNames: ["dependency"],
  registers: [registry],
});

const UUID_PATTERN = /[0-9a-f]{8}-[0-9a-f]{4}-[1-7][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/gi;

/**
 * Converts request paths into low-cardinality route labels. Matched Express
 * routes use the declared pattern; unmatched paths have UUIDs and long
 * identifiers replaced.
 */
export function normalizeMetricPath(path: string): string {
  return path
    .split("?")[0]!
    .replace(UUID_PATTERN, ":id")
    .replace(/\/[0-9a-f]{24,}(?=\/|$)/gi, "/:id")
    .replace(/\/\d+(?=\/|$)/g, "/:id")
    .replace(/\/+$/, "") || "/";
}

function routeLabel(req: Request): string {
  const routePath = (req.route as { path?: string } | undefined)?.path;
  if (routePath) {
    const full = `${req.baseUrl}${routePath}`;
    return normalizeMetricPath(full === "" ? "/" : full);
  }
  return normalizeMetricPath(req.originalUrl || req.path || "/");
}

export function metricsMiddleware(req: Request, res: Response, next: NextFunction): void {
  if (req.path === "/metrics") {
    next();
    return;
  }

  const startedAt = process.hrtime.bigint();
  httpRequestsInFlight.inc();

  res.on("finish", () => {
    httpRequestsInFlight.dec();
    const labels = {
      method: req.method,
      route: routeLabel(req),
      status: String(res.statusCode),
    };
    httpRequestsTotal.inc(labels);
    httpRequestDuration.observe(labels, Number(process.hrtime.bigint() - startedAt) / 1_000_000_000);
  });

  next();
}

async function collectQueueMetrics(): Promise<void> {
  const queues = [
    { name: DISCOVERY_QUEUE_NAME, queue: getDiscoveryQueue() },
    { name: MAINTENANCE_QUEUE_NAME, queue: getMaintenanceQueue() },
  ];

  await Promise.allSettled(
    queues.map(async ({ name, queue }) => {
      const counts = await queue.getJobCounts("waiting", "active", "completed", "failed", "delayed");
      for (const [state, count] of Object.entries(counts)) {
        queueJobs.labels(name, state).set(count);
      }
    }),
  );
}

async function collectDiscoveryMetrics(): Promise<void> {
  try {
    const rows = await prisma.discoveryJob.groupBy({
      by: ["status"],
      where: { createdAt: { gte: new Date(Date.now() - 24 * 60 * 60 * 1000) } },
      _count: { _all: true },
    });
    for (const row of rows) {
      discoveryJobs.labels(row.status).set(row._count._all);
    }
  } catch {
    // A metrics scrape must not fail when the database is temporarily down.
  }
}

async function collectDependencyMetrics(): Promise<void> {
  const [database, redis] = await Promise.allSettled([prisma.$queryRaw`SELECT 1`, redisPing()]);
  dependencyUp.labels("database").set(database.status === "fulfilled" ? 1 : 0);
  dependencyUp.labels("redis").set(redis.status === "fulfilled" && redis.value ? 1 : 0);
}

export async function renderMetrics(): Promise<string> {
  await Promise.allSettled([collectQueueMetrics(), collectDiscoveryMetrics(), collectDependencyMetrics()]);
  return registry.metrics();
}

function bearerToken(header: string | undefined): string | null {
  if (!header?.startsWith("Bearer ")) return null;
  return header.slice("Bearer ".length).trim();
}

/** Metrics are disabled entirely unless a token is configured. */
export function metricsAuthorized(header: string | undefined): boolean {
  const configured = env.METRICS_TOKEN?.trim();
  if (!configured) return false;
  const provided = bearerToken(header);
  if (!provided || provided.length !== configured.length) return false;

  let mismatch = 0;
  for (let index = 0; index < configured.length; index += 1) {
    mismatch |= configured.charCodeAt(index) ^ provided.charCodeAt(index);
  }
  return mismatch === 0;
}
