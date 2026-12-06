import "dotenv/config";
import { z } from "zod";

const boolFromEnv = (defaultValue: boolean) =>
  z.preprocess((value) => {
    if (value === undefined || value === "") return defaultValue;
    if (typeof value === "boolean") return value;
    return ["1", "true", "yes", "on"].includes(String(value).toLowerCase());
  }, z.boolean());

const intFromEnv = (defaultValue: number, min = 0, max = Number.MAX_SAFE_INTEGER) =>
  z.preprocess((value) => {
    if (value === undefined || value === "") return defaultValue;
    return Number(value);
  }, z.number().int().min(min).max(max));

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  APP_NAME: z.string().default("Infra Inventory System"),
  APP_URL: z.string().default("http://localhost:8080"),
  PORT: intFromEnv(4000, 1, 65535),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),

  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  REDIS_URL: z.string().default("redis://localhost:6379"),

  JWT_ACCESS_SECRET: z.string().min(32, "JWT_ACCESS_SECRET must be at least 32 characters"),
  JWT_ACCESS_TTL_MINUTES: intFromEnv(15, 1, 1440),
  JWT_REFRESH_TTL_DAYS: intFromEnv(7, 1, 90),
  JWT_ISSUER: z.string().default("infravault"),

  COOKIE_SECURE: boolFromEnv(false),
  COOKIE_DOMAIN: z.string().optional(),

  CORS_ORIGINS: z
    .string()
    .default("http://localhost:5173")
    .transform((value) =>
      value
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean),
    ),

  ENCRYPTION_KEY: z
    .string()
    .min(1, "ENCRYPTION_KEY is required")
    .refine((value) => {
      try {
        return Buffer.from(value, "base64").length === 32;
      } catch {
        return false;
      }
    }, "ENCRYPTION_KEY must be a base64 encoded 32-byte key"),

  ADMIN_EMAIL: z.string().optional(),
  ADMIN_PASSWORD: z.string().optional(),
  ADMIN_FIRST_NAME: z.string().default("System"),
  ADMIN_LAST_NAME: z.string().default("Administrator"),

  SEED_DEMO: boolFromEnv(false),
  QUEUE_PREFIX: z.string().default("infravault"),
  DISCOVERY_CONCURRENCY: intFromEnv(2, 1, 50),

  RATE_LIMIT_DISABLED: boolFromEnv(false),
  RATE_LIMIT_POINTS: intFromEnv(300, 1, 100_000),
  RATE_LIMIT_DURATION_SECONDS: intFromEnv(60, 1, 3600),
  LOGIN_MAX_ATTEMPTS: intFromEnv(8, 1, 100),
  LOGIN_LOCK_MINUTES: intFromEnv(15, 1, 1440),

  MAX_UPLOAD_MB: intFromEnv(25, 1, 500),
  UPLOAD_DIR: z.string().default("./uploads"),

  // Prometheus scrapes /metrics with this bearer token. When unset the
  // endpoint returns 404 so an unconfigured deployment cannot leak metrics.
  METRICS_TOKEN: z.string().optional(),
});

export type Env = z.infer<typeof envSchema>;

function loadEnv(): Env {
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((issue) => `  - ${issue.path.join(".")}: ${issue.message}`).join("\n");
    console.error(`Invalid environment configuration:\n${issues}`);
    process.exit(1);
  }
  return parsed.data;
}

export const env = loadEnv();

export const isProduction = env.NODE_ENV === "production";
export const isTest = env.NODE_ENV === "test";
