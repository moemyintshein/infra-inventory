import Redis from "ioredis";
import { env, isTest } from "../config/env";
import { logger } from "./logger";

let client: Redis | null = null;
let warned = false;

export function getRedis(): Redis {
  if (!client) {
    client = new Redis(env.REDIS_URL, {
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
      lazyConnect: true,
      retryStrategy: (times) => Math.min(times * 500, 5000),
    });
    client.on("error", (error: Error) => {
      if (!warned && !isTest) {
        warned = true;
        logger.warn({ err: error.message }, "Redis is unavailable; falling back to in-memory behaviour where possible");
      }
    });
  }
  return client;
}

export async function redisPing(): Promise<boolean> {
  try {
    const redis = getRedis();
    if (redis.status === "wait") await redis.connect();
    const reply = await redis.ping();
    return reply === "PONG";
  } catch {
    return false;
  }
}

export async function redisGet(key: string): Promise<string | null> {
  try {
    const redis = getRedis();
    if (redis.status === "wait") await redis.connect();
    return await redis.get(key);
  } catch {
    return null;
  }
}

export async function redisSetEx(key: string, ttlSeconds: number, value: string): Promise<void> {
  try {
    const redis = getRedis();
    if (redis.status === "wait") await redis.connect();
    await redis.set(key, value, "EX", ttlSeconds);
  } catch {
    // Revocation is best-effort; access tokens are short lived.
  }
}

export async function closeRedis(): Promise<void> {
  if (client) {
    await client.quit().catch(() => undefined);
    client = null;
  }
}

export function revokedKey(userId: string): string {
  return `${env.QUEUE_PREFIX}:auth:revoked:${userId}`;
}

export function sessionActivityKey(sessionId: string): string {
  return `${env.QUEUE_PREFIX}:auth:session:${sessionId}`;
}

/** Records activity for a browser session so refresh-token rotation can enforce an idle timeout. */
export async function touchSessionActivity(sessionId: string): Promise<void> {
  await redisSetEx(
    sessionActivityKey(sessionId),
    env.JWT_REFRESH_TTL_DAYS * 24 * 60 * 60,
    String(Date.now()),
  );
}

export async function getSessionLastActivity(sessionId: string): Promise<number | null> {
  const value = await redisGet(sessionActivityKey(sessionId));
  if (value === null) return null;
  const timestamp = Number(value);
  return Number.isFinite(timestamp) ? timestamp : null;
}

/** Removes the activity marker, e.g. after signing out or in tests. */
export async function clearSessionActivity(sessionId: string): Promise<void> {
  try {
    const redis = getRedis();
    if (redis.status === "wait") await redis.connect();
    await redis.del(sessionActivityKey(sessionId));
  } catch {
    // Best effort; a stale marker only delays idle expiry.
  }
}

/** Records the lowest token version that is still accepted for a user. */
export async function revokeUserTokens(userId: string, tokenVersion: number): Promise<void> {
  await redisSetEx(revokedKey(userId), 60 * 60 * 24, String(tokenVersion));
}

export async function isTokenVersionRevoked(userId: string, tokenVersion: number): Promise<boolean> {
  const value = await redisGet(revokedKey(userId));
  if (value === null) return false;
  return tokenVersion < Number(value);
}

export function queueConnectionOptions() {
  const url = new URL(env.REDIS_URL);
  return {
    host: url.hostname,
    port: Number(url.port || 6379),
    username: url.username || undefined,
    password: url.password || undefined,
    maxRetriesPerRequest: null as null,
  };
}
