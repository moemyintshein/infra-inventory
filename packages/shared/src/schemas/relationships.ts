import { z } from "zod";
import { RELATIONSHIP_TYPES } from "../enums";
import { optionalText } from "../fields";

export const relationshipCreateSchema = z
  .object({
    sourceAssetId: z.string().uuid("Select a source asset"),
    targetAssetId: z.string().uuid("Select a target asset"),
    type: z.enum(RELATIONSHIP_TYPES),
    verified: z.boolean().optional().default(true),
    confidence: z.coerce.number().int().min(0).max(100).optional(),
    source: z.enum(["manual", "ansible", "vmware", "storage_api", "network_api", "import", "other"]).default("manual"),
    description: optionalText(500),
  })
  .refine((data) => data.sourceAssetId !== data.targetAssetId, {
    message: "An asset cannot be related to itself",
    path: ["targetAssetId"],
  });

export const relationshipUpdateSchema = z.object({
  type: z.enum(RELATIONSHIP_TYPES).optional(),
  verified: z.boolean().optional(),
  confidence: z.coerce.number().int().min(0).max(100).optional(),
  description: optionalText(500),
});

export const impactAnalysisQuerySchema = z.object({
  direction: z.enum(["upstream", "downstream", "both"]).default("both"),
  depth: z.coerce.number().int().min(1).max(5).default(3),
});
