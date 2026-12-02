import { createApp } from "./app";
import { env } from "./config/env";
import { logger } from "./lib/logger";
import { prisma } from "./lib/prisma";
import { closeRedis } from "./lib/redis";

async function main(): Promise<void> {
  const app = createApp();
  const server = app.listen(env.PORT, () => {
    logger.info({ port: env.PORT, environment: env.NODE_ENV }, "Infra Inventory System API listening");
  });

  server.headersTimeout = 65_000;
  server.requestTimeout = 60_000;

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, "Shutting down");
    const timeout = setTimeout(() => {
      logger.error("Graceful shutdown timed out, forcing exit");
      process.exit(1);
    }, 15_000);
    timeout.unref();

    server.close(async (error) => {
      if (error) logger.error({ err: error }, "Error closing HTTP server");
      await prisma.$disconnect().catch(() => undefined);
      await closeRedis();
      clearTimeout(timeout);
      process.exit(error ? 1 : 0);
    });
  };

  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("unhandledRejection", (reason) => {
    logger.error({ err: reason }, "Unhandled promise rejection");
  });
  process.on("uncaughtException", (error) => {
    logger.fatal({ err: error }, "Uncaught exception");
    process.exit(1);
  });
}

main().catch((error) => {
  logger.fatal({ err: error }, "Failed to start Infra Inventory System API");
  process.exit(1);
});
