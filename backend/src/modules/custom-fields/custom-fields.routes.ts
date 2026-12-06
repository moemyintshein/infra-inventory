import { Router } from "express";
import type { Request } from "express";
import { z } from "zod";
import { customFieldDefinitionSchema, customFieldUpdateSchema, idParamSchema } from "@infravault/shared";
import { asyncHandler } from "../../middleware/error-handler";
import { validate } from "../../middleware/validate";
import { requirePermission } from "../../middleware/auth";
import { sendCreated, sendData, sendNoContent } from "../../lib/http";
import * as service from "./custom-fields.service";

export const customFieldsRouter = Router();

function actor(req: Request) {
  return { id: req.user!.id, email: req.user!.email };
}

const listSchema = z.object({
  assetTypeId: z.string().uuid().optional(),
  includeInactive: z.enum(["true", "false"]).optional(),
});

customFieldsRouter.get(
  "/",
  requirePermission("asset:read"),
  validate(listSchema, "query"),
  asyncHandler(async (req, res) => {
    const query = req.validatedQuery as z.infer<typeof listSchema>;
    const includeInactive = query.includeInactive === "true" && req.user!.permissions.includes("setting:manage");
    sendData(res, await service.listDefinitions({ assetTypeId: query.assetTypeId, includeInactive }));
  }),
);

customFieldsRouter.post(
  "/",
  requirePermission("setting:manage"),
  validate(customFieldDefinitionSchema),
  asyncHandler(async (req, res) => {
    sendCreated(res, await service.createDefinition(req.validatedBody as never, actor(req), req));
  }),
);

customFieldsRouter.patch(
  "/:id",
  requirePermission("setting:manage"),
  validate(idParamSchema, "params"),
  validate(customFieldUpdateSchema),
  asyncHandler(async (req, res) => {
    sendData(
      res,
      await service.updateDefinition((req.validatedParams as { id: string }).id, req.validatedBody as never, actor(req), req),
    );
  }),
);

customFieldsRouter.delete(
  "/:id",
  requirePermission("setting:manage"),
  validate(idParamSchema, "params"),
  asyncHandler(async (req, res) => {
    await service.deleteDefinition((req.validatedParams as { id: string }).id, actor(req), req);
    sendNoContent(res);
  }),
);
