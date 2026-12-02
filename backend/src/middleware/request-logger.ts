import { randomUUID } from "node:crypto";
import pinoHttp from "pino-http";
import type { Request, Response } from "express";
import { logger } from "../lib/logger";

export const requestLogger = pinoHttp({
  logger,
  genReqId: (req: Request, res: Response) => {
    const existing = (req as Request & { id?: string }).id;
    if (existing) return existing;
    const incoming = req.headers["x-request-id"];
    const id = typeof incoming === "string" && incoming.length <= 100 ? incoming : randomUUID();
    (req as Request & { id?: string }).id = id;
    res.setHeader("x-request-id", id);
    return id;
  },
  autoLogging: {
    ignore: (req) => req.url === "/healthz" || req.url === "/readyz" || req.url === "/api/v1/health",
  },
  customLogLevel: (_req, res, error) => {
    if (error || res.statusCode >= 500) return "error";
    if (res.statusCode >= 400) return "warn";
    return "info";
  },
  customSuccessMessage: (req, res) => `${req.method} ${req.url} ${res.statusCode}`,
  customErrorMessage: (req, res) => `${req.method} ${req.url} ${res.statusCode}`,
  serializers: {
    req: (req) => ({ id: req.id, method: req.method, url: req.url, remoteAddress: req.remoteAddress }),
    res: (res) => ({ statusCode: res.statusCode }),
  },
});
