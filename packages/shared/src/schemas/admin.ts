import { z } from "zod";
import { ASSET_CATEGORIES } from "../enums";
import { optionalInt, optionalText, uuidSchema } from "../fields";

export const assetTypeCreateSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(100),
  slug: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .regex(/^[a-z0-9_]+$/, "Use lowercase letters, numbers and underscores")
    .optional(),
  category: z.enum(ASSET_CATEGORIES),
  description: optionalText(500),
  icon: optionalText(50),
  sortOrder: optionalInt(0, 1000),
});

export const assetTypeUpdateSchema = assetTypeCreateSchema.partial();

export const environmentCreateSchema = z.object({
  name: z.string().trim().min(1).max(100),
  slug: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .regex(/^[a-z0-9_-]+$/, "Use lowercase letters, numbers, dashes and underscores"),
  description: optionalText(500),
  color: z
    .string()
    .trim()
    .regex(/^#[0-9a-fA-F]{6}$/, "Use a hex colour such as #64748b")
    .optional(),
  sortOrder: optionalInt(0, 1000),
});

export const environmentUpdateSchema = environmentCreateSchema.partial();

export const locationCreateSchema = z.object({
  name: z.string().trim().min(1).max(150),
  code: z
    .string()
    .trim()
    .min(1)
    .max(50)
    .regex(/^[A-Za-z0-9_-]+$/, "Use letters, numbers, dashes and underscores"),
  siteType: optionalText(50),
  address: optionalText(255),
  city: optionalText(100),
  country: optionalText(100),
  notes: optionalText(1000),
});

export const locationUpdateSchema = locationCreateSchema.partial();

export const rackCreateSchema = z.object({
  locationId: uuidSchema,
  name: z.string().trim().min(1).max(100),
  row: optionalText(50),
  position: optionalText(50),
  totalUnits: optionalInt(1, 100),
  description: optionalText(500),
});

export const rackUpdateSchema = rackCreateSchema.partial();

export const operatingSystemCreateSchema = z.object({
  name: z.string().trim().min(1).max(100),
  version: z.string().trim().min(1).max(100),
  family: z.enum(["linux", "windows", "unix", "other"]).default("linux"),
  vendor: optionalText(100),
  eolDate: z.preprocess((v) => (v === "" || v === null ? undefined : v), z.coerce.date().optional()),
});

export const operatingSystemUpdateSchema = operatingSystemCreateSchema.partial().extend({
  family: z.enum(["linux", "windows", "unix", "other"]).optional(),
});

export const systemSettingUpdateSchema = z.object({
  value: z.unknown(),
  description: optionalText(500),
});

export const notificationUpdateSchema = z.object({
  isRead: z.boolean(),
});

export const notificationPreferencesSchema = z.object({
  preferences: z.record(z.string(), z.boolean()),
});

export const integrationCreateSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(150),
  type: z.enum(["ansible", "vmware", "storage_powerstore", "storage_unity", "storage_powerprotect", "network", "kubernetes", "device_import"]),
  vendor: optionalText(100),
  endpoint: z.preprocess((v) => (v === "" || v === null ? undefined : v), z.url("Enter a valid endpoint URL").max(500).optional()),
  config: z.record(z.string(), z.unknown()).optional().default({}),
  credentialId: z.preprocess((v) => (v === "" || v === null ? undefined : v), z.string().uuid().optional()),
  isEnabled: z.boolean().optional().default(true),
  schedule: optionalText(100),
});

export const integrationUpdateSchema = integrationCreateSchema.partial().extend({
  config: z.record(z.string(), z.unknown()).optional(),
  isEnabled: z.boolean().optional(),
  endpoint: z.preprocess(
    (v) => (v === "" ? null : v === undefined ? undefined : v),
    z.url("Enter a valid endpoint URL").max(500).nullable().optional(),
  ),
  credentialId: z.preprocess(
    (v) => (v === "" ? null : v === undefined ? undefined : v),
    z.string().uuid().nullable().optional(),
  ),
});

export const credentialCreateSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(150),
  username: optionalText(150),
  secret: z.string().min(1, "Secret is required").max(4000),
  secretType: z.enum(["password", "token", "ssh_key"]).default("password"),
});

export const credentialUpdateSchema = z.object({
  name: z.string().trim().min(1).max(150).optional(),
  username: optionalText(150),
  secret: z.string().min(1).max(4000).optional(),
  secretType: z.enum(["password", "token", "ssh_key"]).optional(),
});

export const discoveryRunSchema = z.object({
  integrationId: z.string().uuid("Select an integration"),
  mode: z.enum(["full", "incremental", "dry_run"]).default("full"),
});

export const discoveryScheduleSchema = z.object({
  integrationId: z.string().uuid(),
  cronExpression: z
    .string()
    .trim()
    .min(9)
    .max(100)
    .regex(/^[\d*/,\-\s]+$/, "Enter a valid cron expression"),
  timezone: z.string().trim().max(100).optional().default("UTC"),
  isEnabled: z.boolean().optional().default(true),
});

export const discoveryScheduleUpdateSchema = z.object({
  cronExpression: z
    .string()
    .trim()
    .min(9)
    .max(100)
    .regex(/^[\d*/,\-\s]+$/, "Enter a valid cron expression")
    .optional(),
  timezone: z.string().trim().max(100).optional(),
  isEnabled: z.boolean().optional(),
});

export const importCommitSchema = z.object({
  /** Server-side token returned by the preview step. */
  previewId: z.string().uuid(),
  mapping: z.record(z.string(), z.string()).optional(),
  dryRun: z.boolean().optional().default(false),
});

export const importPreviewSchema = z.object({
  type: z.enum(["server", "storage", "network", "application", "ip"]).default("server"),
  mapping: z.record(z.string(), z.string()).optional(),
});
