import { Router } from "express";
import type { Request } from "express";
import { z } from "zod";
import {
  assetServiceCreateSchema,
  assetServiceUpdateSchema,
  idParamSchema,
  serviceCreateSchema,
  serviceUpdateSchema,
} from "@infravault/shared";
import { asyncHandler } from "../../middleware/error-handler";
import { validate } from "../../middleware/validate";
import { requirePermission } from "../../middleware/auth";
import { sendCreated, sendData, sendNoContent, sendPaginated } from "../../lib/http";
import * as service from "./services.service";

export const servicesRouter = Router();

function actor(req: Request) {
  return { id: req.user!.id, email: req.user!.email };
}

servicesRouter.get(
  "/",
  requirePermission("service:read"),
  validate(z.object({ q: z.string().trim().max(200).optional(), serviceType: z.string().optional() }), "query"),
  asyncHandler(async (req, res) => {
    sendData(res, await service.listServices(req.validatedQuery as never));
  }),
);

servicesRouter.post(
  "/",
  requirePermission("service:write"),
  validate(serviceCreateSchema),
  asyncHandler(async (req, res) => {
    sendCreated(res, await service.createService(req.validatedBody as Record<string, unknown>, actor(req), req));
  }),
);

servicesRouter.patch(
  "/:id",
  requirePermission("service:write"),
  validate(idParamSchema, "params"),
  validate(serviceUpdateSchema),
  asyncHandler(async (req, res) => {
    sendData(
      res,
      await service.updateService(
        (req.validatedParams as { id: string }).id,
        req.validatedBody as Record<string, unknown>,
        actor(req),
        req,
      ),
    );
  }),
);

servicesRouter.delete(
  "/:id",
  requirePermission("service:delete"),
  validate(idParamSchema, "params"),
  asyncHandler(async (req, res) => {
    await service.deleteService((req.validatedParams as { id: string }).id, actor(req), req);
    sendNoContent(res);
  }),
);

const assignmentListSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(25),
  q: z.string().trim().max(200).optional(),
  assetId: z.string().uuid().optional(),
  serviceId: z.string().uuid().optional(),
  runningStatus: z.string().optional(),
  source: z.string().optional(),
});

servicesRouter.get(
  "/assignments",
  requirePermission("service:read"),
  validate(assignmentListSchema, "query"),
  asyncHandler(async (req, res) => {
    const result = await service.listAssetServices(req.validatedQuery as never);
    sendPaginated(res, result.items as never[], result.meta);
  }),
);

servicesRouter.post(
  "/assignments",
  requirePermission("service:write"),
  validate(assetServiceCreateSchema),
  asyncHandler(async (req, res) => {
    sendCreated(res, await service.createAssetService(req.validatedBody as Record<string, unknown>, actor(req), req));
  }),
);

servicesRouter.patch(
  "/assignments/:id",
  requirePermission("service:write"),
  validate(idParamSchema, "params"),
  validate(assetServiceUpdateSchema),
  asyncHandler(async (req, res) => {
    sendData(
      res,
      await service.updateAssetService(
        (req.validatedParams as { id: string }).id,
        req.validatedBody as Record<string, unknown>,
        actor(req),
        req,
      ),
    );
  }),
);

servicesRouter.delete(
  "/assignments/:id",
  requirePermission("service:delete"),
  validate(idParamSchema, "params"),
  asyncHandler(async (req, res) => {
    await service.deleteAssetService((req.validatedParams as { id: string }).id, actor(req), req);
    sendNoContent(res);
  }),
);
