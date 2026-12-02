import { z } from "zod";
import { APPLICATION_STATUSES, CRITICALITIES } from "../enums";
import { nullableUuid, optionalEmail, optionalInt, optionalText, optionalTextLong } from "../fields";

export const applicationCreateSchema = z.object({
  name: z.string().trim().min(1, "Application name is required").max(200),
  code: z
    .string()
    .trim()
    .min(1, "Application code is required")
    .max(50)
    .regex(/^[A-Za-z0-9_-]+$/, "Use letters, numbers, dashes and underscores only")
    .transform((v) => v.toUpperCase()),
  description: optionalTextLong(4000),
  category: optionalText(100),
  environmentId: nullableUuid,
  businessOwner: optionalText(150),
  technicalOwner: optionalText(150),
  ownerEmail: optionalEmail,
  ownerPhone: optionalText(50),
  criticality: z.enum(CRITICALITIES).default("medium"),
  productionUrl: optionalText(500),
  uatUrl: optionalText(500),
  sitUrl: optionalText(500),
  status: z.enum(APPLICATION_STATUSES).default("active"),
});

export const applicationUpdateSchema = applicationCreateSchema.partial().extend({
  name: z.string().trim().min(1).max(200).optional(),
  criticality: z.enum(CRITICALITIES).optional(),
  status: z.enum(APPLICATION_STATUSES).optional(),
  code: z
    .string()
    .trim()
    .min(1)
    .max(50)
    .regex(/^[A-Za-z0-9_-]+$/)
    .transform((v) => v.toUpperCase())
    .optional(),
});

export const applicationServerSchema = z.object({
  assetId: z.string().uuid("Select an asset"),
  role: z.string().trim().min(1).max(50).default("primary"),
  environmentId: nullableUuid,
  notes: optionalText(500),
});

export const applicationUrlSchema = z.object({
  url: z.url("Enter a valid URL").max(500),
  label: optionalText(100),
  type: z.enum(["production", "uat", "sit", "other"]).default("other"),
  isPrimary: z.boolean().optional().default(false),
});

export const applicationDependencySchema = z.object({
  dependsOnApplicationId: z.string().uuid(),
  dependencyType: optionalText(50),
  criticality: z.enum(CRITICALITIES).default("medium"),
  verified: z.boolean().optional().default(false),
  notes: optionalText(500),
});

export const applicationFilters = ["environmentId", "status", "criticality", "owner", "category"] as const;

export const webServiceSchema = z.object({
  name: z.string().trim().min(1).max(200),
  applicationId: nullableUuid,
  assetId: nullableUuid,
  url: z.url("Enter a valid URL").max(500),
  protocol: z.enum(["http", "https", "tcp", "udp", "other"]).default("https"),
  port: optionalInt(1, 65535),
  path: optionalText(500),
  authType: optionalText(100),
  environmentId: nullableUuid,
  status: optionalText(50),
  description: optionalText(1000),
});
