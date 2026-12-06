import express, { type Express } from "express";
import helmet from "helmet";
import cors from "cors";
import cookieParser from "cookie-parser";
import { env, isProduction } from "./config/env";
import { logger } from "./lib/logger";
import { prisma } from "./lib/prisma";
import { redisPing } from "./lib/redis";
import { requestId, errorHandler, notFoundHandler } from "./middleware/error-handler";
import { requestLogger } from "./middleware/request-logger";
import { apiRateLimit } from "./middleware/rate-limit";
import { metricsAuthorized, metricsMiddleware, registry, renderMetrics } from "./lib/metrics";
import { requireAuth } from "./middleware/auth";
import { authRouter, protectedRouter } from "./routes";
import { APP_VERSION } from "@infravault/shared";
import swaggerUi from "swagger-ui-express";
import { openApiDocument } from "./api-docs/openapi";

export function createApp(): Express {
  const app = express();

  app.disable("x-powered-by");
  app.set("trust proxy", 1);

  app.use(requestId);
  app.use(requestLogger);
  app.use(metricsMiddleware);

  app.use(
    helmet({
      // The API only serves JSON and Swagger UI.
      contentSecurityPolicy: false,
      crossOriginResourcePolicy: { policy: "same-site" },
      // HSTS would break plain-HTTP deployments; enable it when TLS is active.
      hsts: env.COOKIE_SECURE ? { maxAge: 15_552_000, includeSubDomains: true } : false,
    }),
  );

  app.use(
    cors({
      origin(origin, callback) {
        if (!origin) return callback(null, true);
        if (env.CORS_ORIGINS.includes(origin)) return callback(null, true);
        logger.warn({ origin }, "Blocked cross-origin request");
        return callback(null, false);
      },
      credentials: true,
      methods: ["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
      allowedHeaders: ["Content-Type", "Authorization", "X-Request-Id"],
      exposedHeaders: ["X-Request-Id", "Retry-After"],
      maxAge: 600,
    }),
  );

  app.use(express.json({ limit: `${env.MAX_UPLOAD_MB}mb` }));
  app.use(express.urlencoded({ extended: false, limit: "1mb" }));
  app.use(cookieParser());

  const healthHandler = async (_req: express.Request, res: express.Response) => {
    res.status(200).json({
      status: "ok",
      service: "infravault-api",
      version: APP_VERSION,
      uptime: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    });
  };

  app.get("/healthz", healthHandler);
  app.get("/api/v1/health", healthHandler);

  app.get("/metrics", async (req, res) => {
    if (!metricsAuthorized(req.get("authorization"))) {
      res.status(404).end();
      return;
    }
    res.setHeader("Content-Type", registry.contentType);
    res.send(await renderMetrics());
  });

  app.get("/readyz", async (_req, res) => {
    const checks: Record<string, boolean> = { database: false, redis: false };
    try {
      await prisma.$queryRaw`SELECT 1`;
      checks.database = true;
    } catch (error) {
      logger.error({ err: error }, "Database readiness check failed");
    }
    checks.redis = await redisPing();
    const ready = checks.database;
    res.status(ready ? 200 : 503).json({ status: ready ? "ready" : "not-ready", checks });
  });

  app.get("/api/v1/openapi.json", (_req, res) => {
    res.json(openApiDocument);
  });
  app.use(
    "/api/v1/docs",
    swaggerUi.serve,
    swaggerUi.setup(openApiDocument, {
      customSiteTitle: "Infra Inventory System API documentation",
      swaggerOptions: { persistAuthorization: true, displayRequestDuration: true, docExpansion: "none" },
    }),
  );

  app.use("/api/v1", apiRateLimit());
  app.use("/api/v1/auth", authRouter);
  app.use("/api/v1", requireAuth, protectedRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  if (isProduction) {
    logger.info("API initialised in production mode");
  }

  return app;
}
