import { Router } from "express";
import type { Request } from "express";
import { z } from "zod";
import { idParamSchema, impactAnalysisQuerySchema, relationshipCreateSchema, relationshipUpdateSchema } from "@infravault/shared";
import { asyncHandler } from "../../middleware/error-handler";
import { validate } from "../../middleware/validate";
import { requirePermission } from "../../middleware/auth";
import { sendCreated, sendData, sendNoContent } from "../../lib/http";
import * as service from "./relationships.service";

export const relationshipsRouter = Router();

function actor(req: Request) {
  return { id: req.user!.id, email: req.user!.email };
}

relationshipsRouter.get(
  "/",
  requirePermission("relationship:read"),
  validate(
    z.object({
      assetId: z.string().uuid().optional(),
      type: z.string().optional(),
      verified: z.enum(["true", "false"]).optional(),
      source: z.string().optional(),
      limit: z.coerce.number().int().min(1).max(1000).default(500),
    }),
    "query",
  ),
  asyncHandler(async (req, res) => {
    const q = req.validatedQuery as { assetId?: string; type?: string; verified?: string; source?: string; limit: number };
    sendData(
      res,
      await service.listRelationships({
        ...q,
        verified: q.verified === undefined ? undefined : q.verified === "true",
      }),
    );
  }),
);

relationshipsRouter.get(
  "/topology",
  requirePermission("relationship:read"),
  validate(
    z.object({
      rootAssetId: z.string().uuid().optional(),
      depth: z.coerce.number().int().min(1).max(5).default(4),
    }),
    "query",
  ),
  asyncHandler(async (req, res) => {
    sendData(res, await service.getTopology(req.validatedQuery as { rootAssetId?: string; depth: number }));
  }),
);

relationshipsRouter.get(
  "/impact/:assetId",
  requirePermission("relationship:read"),
  validate(z.object({ assetId: z.string().uuid() }), "params"),
  validate(impactAnalysisQuerySchema, "query"),
  asyncHandler(async (req, res) => {
    const assetId = (req.validatedParams as { assetId: string }).assetId;
    const q = req.validatedQuery as { direction: "upstream" | "downstream" | "both"; depth: number };
    sendData(res, await service.getImpact(assetId, q.direction, q.depth));
  }),
);

relationshipsRouter.post(
  "/",
  requirePermission("relationship:write"),
  validate(relationshipCreateSchema),
  asyncHandler(async (req, res) => {
    sendCreated(res, await service.createRelationship(req.validatedBody as Record<string, unknown>, actor(req), req));
  }),
);

relationshipsRouter.patch(
  "/:id",
  requirePermission("relationship:write"),
  validate(idParamSchema, "params"),
  validate(relationshipUpdateSchema),
  asyncHandler(async (req, res) => {
    sendData(
      res,
      await service.updateRelationship(
        (req.validatedParams as { id: string }).id,
        req.validatedBody as Record<string, unknown>,
        actor(req),
        req,
      ),
    );
  }),
);

relationshipsRouter.delete(
  "/:id",
  requirePermission("relationship:delete"),
  validate(idParamSchema, "params"),
  asyncHandler(async (req, res) => {
    await service.deleteRelationship((req.validatedParams as { id: string }).id, actor(req), req);
    sendNoContent(res);
  }),
);
