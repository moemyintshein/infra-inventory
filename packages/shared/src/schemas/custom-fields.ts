import { z } from "zod";

export const CUSTOM_FIELD_TYPES = [
  "text",
  "textarea",
  "number",
  "date",
  "boolean",
  "select",
  "multi_select",
  "url",
  "email",
] as const;

export type CustomFieldType = (typeof CUSTOM_FIELD_TYPES)[number];

const optionsSchema = z.array(z.string().trim().min(1, "Option values cannot be empty").max(100)).max(100);

export const customFieldDefinitionSchema = z
  .object({
    key: z
      .string()
      .trim()
      .min(1, "A field key is required")
      .max(50)
      .regex(/^[a-z][a-z0-9_]*$/, "Use lowercase letters, numbers and underscores, starting with a letter"),
    label: z.string().trim().min(1, "A label is required").max(100),
    description: z.string().trim().max(500).optional().nullable(),
    fieldType: z.enum(CUSTOM_FIELD_TYPES),
    assetTypeId: z.string().uuid().optional().nullable(),
    options: optionsSchema.optional().nullable(),
    isRequired: z.boolean().optional(),
    isSearchable: z.boolean().optional(),
    showInList: z.boolean().optional(),
    sortOrder: z.number().int().min(0).max(10_000).optional(),
    isActive: z.boolean().optional(),
  })
  .superRefine((value, ctx) => {
    if ((value.fieldType === "select" || value.fieldType === "multi_select") && (!value.options || value.options.length === 0)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Select fields require at least one option",
        path: ["options"],
      });
    }
  });

export const customFieldUpdateSchema = z
  .object({
    key: z
      .string()
      .trim()
      .min(1)
      .max(50)
      .regex(/^[a-z][a-z0-9_]*$/, "Use lowercase letters, numbers and underscores, starting with a letter")
      .optional(),
    label: z.string().trim().min(1).max(100).optional(),
    description: z.string().trim().max(500).optional().nullable(),
    fieldType: z.enum(CUSTOM_FIELD_TYPES).optional(),
    assetTypeId: z.string().uuid().optional().nullable(),
    options: optionsSchema.optional().nullable(),
    isRequired: z.boolean().optional(),
    isSearchable: z.boolean().optional(),
    showInList: z.boolean().optional(),
    sortOrder: z.number().int().min(0).max(10_000).optional(),
    isActive: z.boolean().optional(),
  })
  .superRefine((value, ctx) => {
    if (value.fieldType && (value.fieldType === "select" || value.fieldType === "multi_select")) {
      if (!value.options || value.options.length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Select fields require at least one option",
          path: ["options"],
        });
      }
    }
  });

export const customFieldValuesSchema = z.object({
  values: z.record(z.string().uuid("Unknown custom field"), z.unknown()),
});

export type CustomFieldDefinitionInput = z.infer<typeof customFieldDefinitionSchema>;
export type CustomFieldDefinitionUpdate = z.infer<typeof customFieldUpdateSchema>;
