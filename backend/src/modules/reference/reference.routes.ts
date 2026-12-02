import { Router } from "express";
import type { Request } from "express";
import {
  assetTypeCreateSchema,
  assetTypeUpdateSchema,
  environmentCreateSchema,
  environmentUpdateSchema,
  idParamSchema,
  locationCreateSchema,
  locationUpdateSchema,
  operatingSystemCreateSchema,
  operatingSystemUpdateSchema,
  rackCreateSchema,
  rackUpdateSchema,
} from "@infravault/shared";
import { asyncHandler } from "../../middleware/error-handler";
import { validate } from "../../middleware/validate";
import { requirePermission } from "../../middleware/auth";
import { sendCreated, sendData, sendNoContent } from "../../lib/http";
import * as service from "./reference.service";

export const referenceRouter = Router();

const read = requirePermission("asset:read", "setting:manage");
const write = requirePermission("setting:manage");

function actor(req: Request) {
  return { id: req.user!.id, email: req.user!.email };
}

referenceRouter.get("/asset-types", read, asyncHandler(async (_req, res) => sendData(res, await service.listAssetTypes())));
referenceRouter.post(
  "/asset-types",
  write,
  validate(assetTypeCreateSchema),
  asyncHandler(async (req, res) =>
    sendCreated(res, await service.createAssetType(req.validatedBody as Record<string, unknown>, actor(req), req)),
  ),
);
referenceRouter.patch(
  "/asset-types/:id",
  write,
  validate(idParamSchema, "params"),
  validate(assetTypeUpdateSchema),
  asyncHandler(async (req, res) =>
    sendData(
      res,
      await service.updateAssetType(
        (req.validatedParams as { id: string }).id,
        req.validatedBody as Record<string, unknown>,
        actor(req),
        req,
      ),
    ),
  ),
);
referenceRouter.delete(
  "/asset-types/:id",
  write,
  validate(idParamSchema, "params"),
  asyncHandler(async (req, res) => {
    await service.deleteAssetType((req.validatedParams as { id: string }).id, actor(req), req);
    sendNoContent(res);
  }),
);

referenceRouter.get("/environments", read, asyncHandler(async (_req, res) => sendData(res, await service.listEnvironments())));
referenceRouter.post(
  "/environments",
  write,
  validate(environmentCreateSchema),
  asyncHandler(async (req, res) =>
    sendCreated(res, await service.createEnvironment(req.validatedBody as Record<string, unknown>, actor(req), req)),
  ),
);
referenceRouter.patch(
  "/environments/:id",
  write,
  validate(idParamSchema, "params"),
  validate(environmentUpdateSchema),
  asyncHandler(async (req, res) =>
    sendData(
      res,
      await service.updateEnvironment(
        (req.validatedParams as { id: string }).id,
        req.validatedBody as Record<string, unknown>,
        actor(req),
        req,
      ),
    ),
  ),
);
referenceRouter.delete(
  "/environments/:id",
  write,
  validate(idParamSchema, "params"),
  asyncHandler(async (req, res) => {
    await service.deleteEnvironment((req.validatedParams as { id: string }).id, actor(req), req);
    sendNoContent(res);
  }),
);

referenceRouter.get("/locations", read, asyncHandler(async (_req, res) => sendData(res, await service.listLocations())));
referenceRouter.post(
  "/locations",
  write,
  validate(locationCreateSchema),
  asyncHandler(async (req, res) =>
    sendCreated(res, await service.createLocation(req.validatedBody as Record<string, unknown>, actor(req), req)),
  ),
);
referenceRouter.patch(
  "/locations/:id",
  write,
  validate(idParamSchema, "params"),
  validate(locationUpdateSchema),
  asyncHandler(async (req, res) =>
    sendData(
      res,
      await service.updateLocation(
        (req.validatedParams as { id: string }).id,
        req.validatedBody as Record<string, unknown>,
        actor(req),
        req,
      ),
    ),
  ),
);
referenceRouter.delete(
  "/locations/:id",
  write,
  validate(idParamSchema, "params"),
  asyncHandler(async (req, res) => {
    await service.deleteLocation((req.validatedParams as { id: string }).id, actor(req), req);
    sendNoContent(res);
  }),
);

referenceRouter.post(
  "/racks",
  write,
  validate(rackCreateSchema),
  asyncHandler(async (req, res) =>
    sendCreated(res, await service.createRack(req.validatedBody as Record<string, unknown>, actor(req), req)),
  ),
);
referenceRouter.patch(
  "/racks/:id",
  write,
  validate(idParamSchema, "params"),
  validate(rackUpdateSchema),
  asyncHandler(async (req, res) =>
    sendData(
      res,
      await service.updateRack(
        (req.validatedParams as { id: string }).id,
        req.validatedBody as Record<string, unknown>,
        actor(req),
        req,
      ),
    ),
  ),
);
referenceRouter.delete(
  "/racks/:id",
  write,
  validate(idParamSchema, "params"),
  asyncHandler(async (req, res) => {
    await service.deleteRack((req.validatedParams as { id: string }).id, actor(req), req);
    sendNoContent(res);
  }),
);

referenceRouter.get(
  "/operating-systems",
  read,
  asyncHandler(async (_req, res) => sendData(res, await service.listOperatingSystems())),
);
referenceRouter.post(
  "/operating-systems",
  write,
  validate(operatingSystemCreateSchema),
  asyncHandler(async (req, res) =>
    sendCreated(res, await service.createOperatingSystem(req.validatedBody as Record<string, unknown>, actor(req), req)),
  ),
);
referenceRouter.patch(
  "/operating-systems/:id",
  write,
  validate(idParamSchema, "params"),
  validate(operatingSystemUpdateSchema),
  asyncHandler(async (req, res) =>
    sendData(
      res,
      await service.updateOperatingSystem(
        (req.validatedParams as { id: string }).id,
        req.validatedBody as Record<string, unknown>,
        actor(req),
        req,
      ),
    ),
  ),
);
referenceRouter.delete(
  "/operating-systems/:id",
  write,
  validate(idParamSchema, "params"),
  asyncHandler(async (req, res) => {
    await service.deleteOperatingSystem((req.validatedParams as { id: string }).id, actor(req), req);
    sendNoContent(res);
  }),
);
