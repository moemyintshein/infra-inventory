import { Router } from "express";
import type { Request } from "express";
import { z } from "zod";
import {
  idParamSchema,
  storageHostMappingSchema,
  storagePoolCreateSchema,
  storagePoolUpdateSchema,
  storageSystemCreateSchema,
  storageSystemUpdateSchema,
  storageVolumeCreateSchema,
  storageVolumeUpdateSchema,
} from "@infravault/shared";
import { asyncHandler } from "../../middleware/error-handler";
import { validate } from "../../middleware/validate";
import { requirePermission } from "../../middleware/auth";
import { sendCreated, sendData, sendNoContent, sendPaginated } from "../../lib/http";
import * as service from "./storage.service";

export const storageRouter = Router();

const listSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(25),
  sort: z.string().optional(),
  q: z.string().trim().max(200).optional(),
  vendor: z.string().optional(),
  adapter: z.string().optional(),
  healthStatus: z.string().optional(),
  environmentId: z.string().uuid().optional(),
  locationId: z.string().uuid().optional(),
});

function actor(req: Request) {
  return { id: req.user!.id, email: req.user!.email };
}

storageRouter.get(
  "/systems",
  requirePermission("storage:read"),
  validate(listSchema, "query"),
  asyncHandler(async (req, res) => {
    const result = await service.listStorageSystems(req.validatedQuery as never);
    sendPaginated(res, result.items as never[], result.meta);
  }),
);

storageRouter.get(
  "/systems/:id",
  requirePermission("storage:read"),
  validate(idParamSchema, "params"),
  asyncHandler(async (req, res) => {
    sendData(res, await service.getStorageSystem((req.validatedParams as { id: string }).id));
  }),
);

storageRouter.post(
  "/systems",
  requirePermission("storage:write"),
  validate(storageSystemCreateSchema),
  asyncHandler(async (req, res) => {
    sendCreated(res, await service.createStorageSystem(req.validatedBody as Record<string, unknown>, actor(req), req));
  }),
);

storageRouter.patch(
  "/systems/:id",
  requirePermission("storage:write"),
  validate(idParamSchema, "params"),
  validate(storageSystemUpdateSchema),
  asyncHandler(async (req, res) => {
    sendData(
      res,
      await service.updateStorageSystem(
        (req.validatedParams as { id: string }).id,
        req.validatedBody as Record<string, unknown>,
        actor(req),
        req,
      ),
    );
  }),
);

storageRouter.delete(
  "/systems/:id",
  requirePermission("storage:delete"),
  validate(idParamSchema, "params"),
  asyncHandler(async (req, res) => {
    // The linked asset is archived by default; ?deleteAsset=false keeps it.
    const deleteAsset = req.query.deleteAsset !== "false";
    await service.deleteStorageSystem(
      (req.validatedParams as { id: string }).id,
      { deleteAsset },
      actor(req),
      req,
    );
    sendNoContent(res);
  }),
);

const poolListSchema = z.object({
  storageSystemId: z.string().uuid().optional(),
  q: z.string().trim().max(200).optional(),
});

storageRouter.get(
  "/pools",
  requirePermission("storage:read"),
  validate(poolListSchema, "query"),
  asyncHandler(async (req, res) => {
    sendData(res, await service.listPools(req.validatedQuery as never));
  }),
);

storageRouter.post(
  "/pools",
  requirePermission("storage:write"),
  validate(storagePoolCreateSchema),
  asyncHandler(async (req, res) => {
    sendCreated(res, await service.createPool(req.validatedBody as Record<string, unknown>, actor(req), req));
  }),
);

storageRouter.patch(
  "/pools/:id",
  requirePermission("storage:write"),
  validate(idParamSchema, "params"),
  validate(storagePoolUpdateSchema),
  asyncHandler(async (req, res) => {
    sendData(
      res,
      await service.updatePool(
        (req.validatedParams as { id: string }).id,
        req.validatedBody as Record<string, unknown>,
        actor(req),
        req,
      ),
    );
  }),
);

storageRouter.delete(
  "/pools/:id",
  requirePermission("storage:delete"),
  validate(idParamSchema, "params"),
  asyncHandler(async (req, res) => {
    await service.deletePool((req.validatedParams as { id: string }).id, actor(req), req);
    sendNoContent(res);
  }),
);

const volumeListSchema = z.object({
  storageSystemId: z.string().uuid().optional(),
  storagePoolId: z.string().uuid().optional(),
  q: z.string().trim().max(200).optional(),
});

storageRouter.get(
  "/volumes",
  requirePermission("storage:read"),
  validate(volumeListSchema, "query"),
  asyncHandler(async (req, res) => {
    sendData(res, await service.listVolumes(req.validatedQuery as never));
  }),
);

storageRouter.post(
  "/volumes",
  requirePermission("storage:write"),
  validate(storageVolumeCreateSchema),
  asyncHandler(async (req, res) => {
    sendCreated(res, await service.createVolume(req.validatedBody as Record<string, unknown>, actor(req), req));
  }),
);

storageRouter.patch(
  "/volumes/:id",
  requirePermission("storage:write"),
  validate(idParamSchema, "params"),
  validate(storageVolumeUpdateSchema),
  asyncHandler(async (req, res) => {
    sendData(
      res,
      await service.updateVolume(
        (req.validatedParams as { id: string }).id,
        req.validatedBody as Record<string, unknown>,
        actor(req),
        req,
      ),
    );
  }),
);

storageRouter.delete(
  "/volumes/:id",
  requirePermission("storage:delete"),
  validate(idParamSchema, "params"),
  asyncHandler(async (req, res) => {
    await service.deleteVolume((req.validatedParams as { id: string }).id, actor(req), req);
    sendNoContent(res);
  }),
);

storageRouter.post(
  "/mappings",
  requirePermission("storage:write"),
  validate(storageHostMappingSchema),
  asyncHandler(async (req, res) => {
    sendCreated(res, await service.addHostMapping(req.validatedBody as Record<string, unknown>, actor(req), req));
  }),
);

storageRouter.delete(
  "/mappings/:id",
  requirePermission("storage:delete"),
  validate(idParamSchema, "params"),
  asyncHandler(async (req, res) => {
    await service.removeHostMapping((req.validatedParams as { id: string }).id, actor(req), req);
    sendNoContent(res);
  }),
);
