import type { NextFunction, Request, RequestHandler, Response } from "express";
import type { ZodType } from "zod";
import { UnprocessableError } from "../lib/errors";

type Target = "body" | "query" | "params";

/**
 * Validates a request segment against a Zod schema and stores the parsed value
 * on the request. Express 5 exposes `req.query` as a getter, so parsed values
 * are always read from the dedicated `validated*` properties.
 */
export function validate(schema: ZodType, target: Target = "body"): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction) => {
    const result = schema.safeParse(req[target] ?? {});
    if (!result.success) {
      const details = result.error.issues.map((issue) => ({
        path: issue.path.join("."),
        message: issue.message,
      }));
      next(new UnprocessableError("Validation failed", { issues: details }));
      return;
    }

    if (target === "body") req.validatedBody = result.data;
    if (target === "query") req.validatedQuery = result.data;
    if (target === "params") req.validatedParams = result.data;
    next();
  };
}

export function body<T>(req: Request): T {
  return req.validatedBody as T;
}

export function query<T>(req: Request): T {
  return req.validatedQuery as T;
}

export function params<T>(req: Request): T {
  return req.validatedParams as T;
}
