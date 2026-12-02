import type { NextFunction, Request, RequestHandler, Response } from "express";
import { RateLimiterMemory, RateLimiterRedis, type RateLimiterAbstract } from "rate-limiter-flexible";
import { env } from "../config/env";
import { getRedis } from "../lib/redis";
import { RateLimitedError } from "../lib/errors";
import { logger } from "../lib/logger";

interface LimiterOptions {
  keyPrefix: string;
  points: number;
  duration: number;
}

function createLimiter(options: LimiterOptions): RateLimiterAbstract {
  const insuranceLimiter = new RateLimiterMemory({ points: options.points, duration: options.duration });
  try {
    return new RateLimiterRedis({
      storeClient: getRedis(),
      keyPrefix: `${env.QUEUE_PREFIX}:rl:${options.keyPrefix}`,
      points: options.points,
      duration: options.duration,
      insuranceLimiter,
    });
  } catch (error) {
    logger.warn({ err: error }, "Redis rate limiter unavailable, using memory limiter");
    return insuranceLimiter;
  }
}

let apiLimiterInstance: RateLimiterAbstract | null = null;
let loginLimiterInstance: RateLimiterAbstract | null = null;

export function apiRateLimit(): RequestHandler {
  if (env.RATE_LIMIT_DISABLED) {
    return (_req, _res, next) => next();
  }
  apiLimiterInstance ??= createLimiter({
    keyPrefix: "api",
    points: env.RATE_LIMIT_POINTS,
    duration: env.RATE_LIMIT_DURATION_SECONDS,
  });
  return limit(apiLimiterInstance, (req) => req.user?.id ?? req.ip ?? "anonymous", "Too many requests, please slow down");
}

export function loginRateLimit(): RequestHandler {
  if (env.RATE_LIMIT_DISABLED) {
    return (_req, _res, next) => next();
  }
  loginLimiterInstance ??= createLimiter({
    keyPrefix: "login",
    points: env.LOGIN_MAX_ATTEMPTS,
    duration: env.LOGIN_LOCK_MINUTES * 60,
  });
  return limit(
    loginLimiterInstance,
    (req) => {
      const email = typeof (req.body as { email?: unknown })?.email === "string" ? (req.body as { email: string }).email : "";
      return `${req.ip ?? "unknown"}:${email.toLowerCase()}`;
    },
    "Too many sign-in attempts. Please try again later.",
  );
}

function limit(limiter: RateLimiterAbstract, keyFn: (req: Request) => string, message: string): RequestHandler {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      await limiter.consume(keyFn(req));
      next();
    } catch (rejection) {
      const msBeforeNext =
        typeof rejection === "object" && rejection !== null && "msBeforeNext" in rejection
          ? Number((rejection as { msBeforeNext: number }).msBeforeNext)
          : undefined;
      if (msBeforeNext && Number.isFinite(msBeforeNext)) {
        res.setHeader("retry-after", String(Math.ceil(msBeforeNext / 1000)));
      }
      next(new RateLimitedError(message, msBeforeNext ? Math.ceil(msBeforeNext / 1000) : undefined));
    }
  };
}

/** Resets a login counter after a successful sign-in. */
export async function resetLoginLimit(req: Request): Promise<void> {
  if (env.RATE_LIMIT_DISABLED || !loginLimiterInstance) return;
  const email = typeof (req.body as { email?: unknown })?.email === "string" ? (req.body as { email: string }).email : "";
  await loginLimiterInstance.delete(`${req.ip ?? "unknown"}:${email.toLowerCase()}`).catch(() => undefined);
}
