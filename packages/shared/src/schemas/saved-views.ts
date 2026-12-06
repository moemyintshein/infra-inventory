import { z } from "zod";

export const savedViewCreateSchema = z.object({
  name: z.string().trim().min(1, "A view name is required").max(100),
  scope: z.string().trim().min(1).max(40).default("assets"),
  filters: z.record(z.string(), z.unknown()).default({}),
  sort: z.string().trim().max(100).optional().nullable(),
  columns: z.array(z.string().trim().min(1).max(100)).max(100).optional().nullable(),
  isShared: z.boolean().optional(),
  isDefault: z.boolean().optional(),
});

export const savedViewUpdateSchema = savedViewCreateSchema.partial().omit({ scope: true });

export const savedViewQuerySchema = z.object({
  scope: z.string().trim().min(1).max(40).default("assets"),
});

export type SavedViewCreateInput = z.infer<typeof savedViewCreateSchema>;
export type SavedViewUpdateInput = z.infer<typeof savedViewUpdateSchema>;
