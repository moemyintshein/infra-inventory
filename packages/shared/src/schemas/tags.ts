import { z } from "zod";

export const tagCreateSchema = z.object({
  name: z.string().trim().min(1, "Tag name is required").max(60),
  color: z
    .string()
    .trim()
    .regex(/^#[0-9a-fA-F]{6}$/, "Use a hex colour such as #2563eb")
    .optional()
    .nullable(),
  description: z.string().trim().max(250).optional().nullable(),
});

export const tagUpdateSchema = tagCreateSchema.partial();

export const tagAssignmentSchema = z.object({
  tagIds: z.array(z.string().uuid()).max(20, "A maximum of 20 tags is allowed"),
});

export type TagCreateInput = z.infer<typeof tagCreateSchema>;
export type TagUpdateInput = z.infer<typeof tagUpdateSchema>;
