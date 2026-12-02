import { z } from "zod";
import { DOCUMENT_CATEGORIES } from "../enums";
import { nullableUuid, optionalText, optionalTextLong } from "../fields";

export const documentCreateSchema = z.object({
  title: z.string().trim().min(1, "Title is required").max(250),
  category: z.enum(DOCUMENT_CATEGORIES).default("other"),
  content: z.string().max(500_000).default(""),
  tags: z.array(z.string().trim().min(1).max(50)).max(20).optional().default([]),
  relatedAssetId: nullableUuid,
  environmentId: nullableUuid,
  isPublic: z.boolean().optional().default(false),
  changeNote: optionalText(500),
});

export const documentUpdateSchema = documentCreateSchema.partial().extend({
  title: z.string().trim().min(1).max(250).optional(),
  category: z.enum(DOCUMENT_CATEGORIES).optional(),
  content: z.string().max(500_000).optional(),
  tags: z.array(z.string().trim().min(1).max(50)).max(20).optional(),
  isPublic: z.boolean().optional(),
  changeNote: optionalText(500),
});

export const documentQueryFilters = ["category", "tag", "environmentId", "relatedAssetId", "ownerId"] as const;

export const documentTagsSchema = z.object({
  tags: z.array(z.string().trim().min(1).max(50)).max(20),
});

export const maintenanceCreateSchema = z
  .object({
    assetId: z.string().uuid("Select an asset"),
    title: z.string().trim().min(1, "Title is required").max(250),
    description: optionalTextLong(5000),
    type: z.enum(["preventive", "corrective", "emergency", "inspection", "upgrade", "other"]).default("preventive"),
    startTime: z.coerce.date(),
    endTime: z.preprocess((v) => (v === "" || v === null ? undefined : v), z.coerce.date().optional()),
    performedBy: optionalText(150),
    result: z.enum(["success", "partial", "failed", "pending"]).default("pending"),
    remarks: optionalTextLong(5000),
  })
  .refine((data) => !data.endTime || data.endTime >= data.startTime, {
    message: "End time must be after the start time",
    path: ["endTime"],
  });

export const maintenanceUpdateSchema = z.object({
  title: z.string().trim().min(1).max(250).optional(),
  description: optionalTextLong(5000),
  type: z.enum(["preventive", "corrective", "emergency", "inspection", "upgrade", "other"]).optional(),
  startTime: z.coerce.date().optional(),
  endTime: z.preprocess((v) => (v === "" || v === null ? undefined : v), z.coerce.date().optional()),
  performedBy: optionalText(150),
  result: z.enum(["success", "partial", "failed", "pending"]).optional(),
  remarks: optionalTextLong(5000),
});

export const maintenanceQueryFilters = ["assetId", "type", "result", "from", "to", "upcoming"] as const;
