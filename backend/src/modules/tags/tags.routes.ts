import { Router } from "express";
import type { Request } from "express";
import { z } from "zod";
import { idParamSchema, tagAssignmentSchema, tagCreateSchema, tagUpdateSchema } from "@infravault/shared";
import { asyncHandler } from "../../middleware/error-handler";
import { validate } from "../../middleware/validate";
import { requirePermission } from "../../middleware/auth";
import { sendCreated, sendData, sendNoContent } from "../../lib/http";
import * as service from "./tags.service";

export const tagsRouter = Router();

function actor(req: Request) {
  return { id: req.user!.id, email: req.user!.email };
}

const entityTypeSchema = z.enum(["asset", "application", "document", "service"]);
const entityParams = z.object({ entityType: entityTypeSchema, entityId: z.string().uuid() });

tagsRouter.get(
  "/",
  requirePermission("tag:read"),
  validate(z.object({ q: z.string().trim().max(100).optional() }), "query"),
  asyncHandler(async (req, res) => {
    const query = req.validatedQuery as { q?: string };
    sendData(res, await service.listTags(query));
  }),
);

tagsRouter.post(
  "/",
  requirePermission("tag:write"),
  validate(tagCreateSchema),
  asyncHandler(async (req, res) => {
    sendCreated(
      res,
      await service.createTag(req.validatedBody as { name: string; color?: string | null; description?: string | null }, actor(req), req),
    );
  }),
);

tagsRouter.patch(
  "/:id",
  requirePermission("tag:write"),
  validate(idParamSchema, "params"),
  validate(tagUpdateSchema),
  asyncHandler(async (req, res) => {
    sendData(
      res,
      await service.updateTag(
        (req.validatedParams as { id: string }).id,
        req.validatedBody as { name?: string; color?: string | null; description?: string | null },
        actor(req),
        req,
      ),
    );
  }),
);

tagsRouter.delete(
  "/:id",
  requirePermission("tag:delete"),
  validate(idParamSchema, "params"),
  asyncHandler(async (req, res) => {
    await service.deleteTag((req.validatedParams as { id: string }).id, actor(req), req);
    sendNoContent(res);
  }),
);

// Generic assignment endpoints used by entity detail pages. Entity routes also
// expose the same operation under /assets/:id/tags for a stable public API.
tagsRouter.get(
  "/:entityType/:entityId",
  requirePermission("tag:read"),
  validate(entityParams, "params"),
  asyncHandler(async (req, res) => {
    const params = req.validatedParams as z.infer<typeof entityParams>;
    sendData(res, await service.listEntityTags(params.entityType, params.entityId));
  }),
);

tagsRouter.put(
  "/:entityType/:entityId",
  requirePermission("tag:write"),
  validate(entityParams, "params"),
  validate(tagAssignmentSchema),
  asyncHandler(async (req, res) => {
    const params = req.validatedParams as z.infer<typeof entityParams>;
    const body = req.validatedBody as { tagIds: string[] };
    sendData(res, await service.setEntityTags(params.entityType, params.entityId, body.tagIds, actor(req), req));
  }),
);
