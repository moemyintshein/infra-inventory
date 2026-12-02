import type { ErrorRequestHandler, NextFunction, Request, RequestHandler, Response } from "express";
import { ZodError } from "zod";
import { Prisma } from "@prisma/client";
import { AppError } from "../lib/errors";
import { logger } from "../lib/logger";

export function notFoundHandler(req: Request, res: Response): void {
  res.status(404).json({
    error: {
      code: "NOT_FOUND",
      message: `Route ${req.method} ${req.path} was not found`,
      requestId: req.id,
    },
  });
}

export const errorHandler: ErrorRequestHandler = (error, req, res, _next) => {
  if (res.headersSent) {
    return;
  }

  if (error instanceof ZodError) {
    res.status(422).json({
      error: {
        code: "VALIDATION_ERROR",
        message: "Validation failed",
        details: {
          issues: error.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message })),
        },
        requestId: req.id,
      },
    });
    return;
  }

  if (error instanceof AppError) {
    if (error.statusCode >= 500) {
      logger.error({ err: error, requestId: req.id }, "Request failed");
    }
    res.status(error.statusCode).json({
      error: {
        code: error.code,
        message: error.expose ? error.message : "An unexpected error occurred",
        details: error.details,
        requestId: req.id,
      },
    });
    return;
  }

  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    const mapped = mapPrismaError(error);
    if (mapped) {
      res.status(mapped.status).json({
        error: { code: mapped.code, message: mapped.message, details: mapped.details, requestId: req.id },
      });
      return;
    }
  }

  if (error instanceof Prisma.PrismaClientValidationError) {
    res.status(422).json({
      error: { code: "VALIDATION_ERROR", message: "Invalid data supplied to the database layer", requestId: req.id },
    });
    return;
  }

  if (error instanceof SyntaxError && "body" in error) {
    res.status(400).json({
      error: { code: "BAD_REQUEST", message: "Request body contains invalid JSON", requestId: req.id },
    });
    return;
  }

  logger.error({ err: error, requestId: req.id, path: req.path, method: req.method }, "Unhandled error");
  res.status(500).json({
    error: { code: "INTERNAL_ERROR", message: "An unexpected error occurred", requestId: req.id },
  });
};

function mapPrismaError(
  error: Prisma.PrismaClientKnownRequestError,
): { status: number; code: string; message: string; details?: unknown } | null {
  switch (error.code) {
    case "P2002": {
      const target = Array.isArray(error.meta?.target) ? (error.meta.target as string[]).join(", ") : String(error.meta?.target ?? "field");
      return {
        status: 409,
        code: "CONFLICT",
        message: `A record with this ${target} already exists`,
        details: { fields: error.meta?.target },
      };
    }
    case "P2003":
      return {
        status: 409,
        code: "CONFLICT",
        message: "This record is still referenced by other records",
        details: error.meta,
      };
    case "P2025":
      return { status: 404, code: "NOT_FOUND", message: "Record not found" };
    case "P2014":
      return { status: 409, code: "CONFLICT", message: "This change would break existing relationships" };
    default:
      return null;
  }
}

export function requestId(req: Request, res: Response, next: NextFunction): void {
  const incoming = req.get("x-request-id");
  req.id = incoming && incoming.length <= 100 ? incoming : cryptoId();
  res.setHeader("x-request-id", req.id);
  next();
}

function cryptoId(): string {
  return globalThis.crypto.randomUUID();
}

/** Wraps handlers so rejected promises reach the error middleware (Express 5 does this too). */
export function asyncHandler(
  handler: (req: Request, res: Response, next: NextFunction) => Promise<unknown>,
): RequestHandler {
  return (req, res, next) => {
    handler(req, res, next).catch(next);
  };
}
