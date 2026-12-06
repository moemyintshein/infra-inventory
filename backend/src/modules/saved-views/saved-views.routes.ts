import { Router } from "express";
import { idParamSchema, savedViewCreateSchema, savedViewQuerySchema, savedViewUpdateSchema } from "@infravault/shared";
import { asyncHandler } from "../../middleware/error-handler";
import { validate } from "../../middleware/validate";
import { requirePermission } from "../../middleware/auth";
import { sendCreated, sendData, sendNoContent } from "../../lib/http";
import * as service from "./saved-views.service";

export const savedViewsRouter = Router();

// Saved views are personal workspace configuration. Any authenticated user
// with inventory read access may keep private views; shared views are visible
// to everyone with the same permission. Ownership is enforced in the service.
savedViewsRouter.get(
  "/",
  requirePermission("asset:read"),
  validate(savedViewQuerySchema, "query"),
  asyncHandler(async (req, res) => {
    const { scope } = req.validatedQuery as { scope: string };
    sendData(res, await service.listSavedViews(req.user!.id, scope));
  }),
);

savedViewsRouter.post(
  "/",
  requirePermission("asset:read"),
  validate(savedViewCreateSchema),
  asyncHandler(async (req, res) => {
    sendCreated(res, await service.createSavedView(req.user!.id, req.validatedBody as never, req));
  }),
);

savedViewsRouter.patch(
  "/:id",
  requirePermission("asset:read"),
  validate(idParamSchema, "params"),
  validate(savedViewUpdateSchema),
  asyncHandler(async (req, res) => {
    sendData(
      res,
      await service.updateSavedView(
        (req.validatedParams as { id: string }).id,
        req.user!.id,
        req.validatedBody as never,
        { id: req.user!.id, email: req.user!.email },
        req,
      ),
    );
  }),
);

savedViewsRouter.delete(
  "/:id",
  requirePermission("asset:read"),
  validate(idParamSchema, "params"),
  asyncHandler(async (req, res) => {
    await service.deleteSavedView(
      (req.validatedParams as { id: string }).id,
      req.user!.id,
      { id: req.user!.id, email: req.user!.email },
      req,
    );
    sendNoContent(res);
  }),
);
