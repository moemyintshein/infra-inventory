import { Router } from "express";
import type { Request } from "express";
import { z } from "zod";
import {
  idParamSchema,
  ipAddressAssignSchema,
  ipAddressCreateSchema,
  ipAddressUpdateSchema,
  networkDeviceCreateSchema,
  networkDeviceUpdateSchema,
  networkInterfaceSchema,
  networkInterfaceUpdateSchema,
  subnetCreateSchema,
  subnetUpdateSchema,
  vlanCreateSchema,
  vlanUpdateSchema,
} from "@infravault/shared";
import { asyncHandler } from "../../middleware/error-handler";
import { validate } from "../../middleware/validate";
import { requirePermission } from "../../middleware/auth";
import { sendCreated, sendData, sendNoContent, sendPaginated } from "../../lib/http";
import * as service from "./network.service";

export const networkRouter = Router();

function actor(req: Request) {
  return { id: req.user!.id, email: req.user!.email };
}

const deviceListSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(25),
  sort: z.string().optional(),
  q: z.string().trim().max(200).optional(),
  deviceRole: z.string().optional(),
  vendor: z.string().optional(),
  environmentId: z.string().uuid().optional(),
  locationId: z.string().uuid().optional(),
});

networkRouter.get(
  "/devices",
  requirePermission("network:read"),
  validate(deviceListSchema, "query"),
  asyncHandler(async (req, res) => {
    const result = await service.listNetworkDevices(req.validatedQuery as never);
    sendPaginated(res, result.items as never[], result.meta);
  }),
);

networkRouter.get(
  "/devices/:id",
  requirePermission("network:read"),
  validate(idParamSchema, "params"),
  asyncHandler(async (req, res) => {
    sendData(res, await service.getNetworkDevice((req.validatedParams as { id: string }).id));
  }),
);

networkRouter.post(
  "/devices",
  requirePermission("network:write"),
  validate(networkDeviceCreateSchema),
  asyncHandler(async (req, res) => {
    sendCreated(res, await service.createNetworkDevice(req.validatedBody as Record<string, unknown>, actor(req), req));
  }),
);

networkRouter.patch(
  "/devices/:id",
  requirePermission("network:write"),
  validate(idParamSchema, "params"),
  validate(networkDeviceUpdateSchema),
  asyncHandler(async (req, res) => {
    sendData(
      res,
      await service.updateNetworkDevice(
        (req.validatedParams as { id: string }).id,
        req.validatedBody as Record<string, unknown>,
        actor(req),
        req,
      ),
    );
  }),
);

networkRouter.delete(
  "/devices/:id",
  requirePermission("network:delete"),
  validate(idParamSchema, "params"),
  asyncHandler(async (req, res) => {
    const deleteAsset = req.query.deleteAsset !== "false";
    await service.deleteNetworkDevice(
      (req.validatedParams as { id: string }).id,
      { deleteAsset },
      actor(req),
      req,
    );
    sendNoContent(res);
  }),
);

const ifaceListSchema = z.object({
  assetId: z.string().uuid().optional(),
  q: z.string().trim().max(200).optional(),
  status: z.string().optional(),
});

networkRouter.get(
  "/interfaces",
  requirePermission("network:read"),
  validate(ifaceListSchema, "query"),
  asyncHandler(async (req, res) => {
    sendData(res, await service.listInterfaces(req.validatedQuery as never));
  }),
);

networkRouter.post(
  "/interfaces",
  requirePermission("network:write"),
  validate(networkInterfaceSchema),
  asyncHandler(async (req, res) => {
    sendCreated(res, await service.createInterface(req.validatedBody as Record<string, unknown>, actor(req), req));
  }),
);

networkRouter.patch(
  "/interfaces/:id",
  requirePermission("network:write"),
  validate(idParamSchema, "params"),
  validate(networkInterfaceUpdateSchema),
  asyncHandler(async (req, res) => {
    sendData(
      res,
      await service.updateInterface(
        (req.validatedParams as { id: string }).id,
        req.validatedBody as Record<string, unknown>,
        actor(req),
        req,
      ),
    );
  }),
);

networkRouter.delete(
  "/interfaces/:id",
  requirePermission("network:delete"),
  validate(idParamSchema, "params"),
  asyncHandler(async (req, res) => {
    await service.deleteInterface((req.validatedParams as { id: string }).id, actor(req), req);
    sendNoContent(res);
  }),
);

const simpleListSchema = z.object({
  q: z.string().trim().max(200).optional(),
  environmentId: z.string().uuid().optional(),
  vlanId: z.string().uuid().optional(),
});

networkRouter.get(
  "/vlans",
  requirePermission("network:read"),
  validate(simpleListSchema, "query"),
  asyncHandler(async (req, res) => {
    sendData(res, await service.listVlans(req.validatedQuery as never));
  }),
);

networkRouter.post(
  "/vlans",
  requirePermission("network:write"),
  validate(vlanCreateSchema),
  asyncHandler(async (req, res) => {
    sendCreated(res, await service.createVlan(req.validatedBody as Record<string, unknown>, actor(req), req));
  }),
);

networkRouter.patch(
  "/vlans/:id",
  requirePermission("network:write"),
  validate(idParamSchema, "params"),
  validate(vlanUpdateSchema),
  asyncHandler(async (req, res) => {
    sendData(
      res,
      await service.updateVlan(
        (req.validatedParams as { id: string }).id,
        req.validatedBody as Record<string, unknown>,
        actor(req),
        req,
      ),
    );
  }),
);

networkRouter.delete(
  "/vlans/:id",
  requirePermission("network:delete"),
  validate(idParamSchema, "params"),
  asyncHandler(async (req, res) => {
    await service.deleteVlan((req.validatedParams as { id: string }).id, actor(req), req);
    sendNoContent(res);
  }),
);

networkRouter.get(
  "/subnets",
  requirePermission("network:read"),
  validate(simpleListSchema, "query"),
  asyncHandler(async (req, res) => {
    sendData(res, await service.listSubnets(req.validatedQuery as never));
  }),
);

networkRouter.post(
  "/subnets",
  requirePermission("network:write"),
  validate(subnetCreateSchema),
  asyncHandler(async (req, res) => {
    sendCreated(res, await service.createSubnet(req.validatedBody as Record<string, unknown>, actor(req), req));
  }),
);

networkRouter.patch(
  "/subnets/:id",
  requirePermission("network:write"),
  validate(idParamSchema, "params"),
  validate(subnetUpdateSchema),
  asyncHandler(async (req, res) => {
    sendData(
      res,
      await service.updateSubnet(
        (req.validatedParams as { id: string }).id,
        req.validatedBody as Record<string, unknown>,
        actor(req),
        req,
      ),
    );
  }),
);

networkRouter.delete(
  "/subnets/:id",
  requirePermission("network:delete"),
  validate(idParamSchema, "params"),
  asyncHandler(async (req, res) => {
    await service.deleteSubnet((req.validatedParams as { id: string }).id, actor(req), req);
    sendNoContent(res);
  }),
);

const ipListSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(500).default(50),
  q: z.string().trim().max(200).optional(),
  subnetId: z.string().uuid().optional(),
  vlanId: z.string().uuid().optional(),
  environmentId: z.string().uuid().optional(),
  assetId: z.string().uuid().optional(),
  assignmentStatus: z.string().optional(),
});

networkRouter.get(
  "/ip-addresses",
  requirePermission("network:read"),
  validate(ipListSchema, "query"),
  asyncHandler(async (req, res) => {
    const result = await service.listIpAddresses(req.validatedQuery as never);
    sendPaginated(res, result.items as never[], result.meta);
  }),
);

networkRouter.post(
  "/ip-addresses",
  requirePermission("network:write"),
  validate(ipAddressCreateSchema),
  asyncHandler(async (req, res) => {
    sendCreated(res, await service.createIpAddress(req.validatedBody as Record<string, unknown>, actor(req), req));
  }),
);

networkRouter.patch(
  "/ip-addresses/:id",
  requirePermission("network:write"),
  validate(idParamSchema, "params"),
  validate(ipAddressUpdateSchema),
  asyncHandler(async (req, res) => {
    sendData(
      res,
      await service.updateIpAddress(
        (req.validatedParams as { id: string }).id,
        req.validatedBody as Record<string, unknown>,
        actor(req),
        req,
      ),
    );
  }),
);

networkRouter.post(
  "/ip-addresses/:id/assign",
  requirePermission("network:write"),
  validate(idParamSchema, "params"),
  validate(ipAddressAssignSchema),
  asyncHandler(async (req, res) => {
    sendData(
      res,
      await service.assignIp(
        (req.validatedParams as { id: string }).id,
        req.validatedBody as never,
        actor(req),
        req,
      ),
    );
  }),
);

networkRouter.post(
  "/ip-addresses/:id/release",
  requirePermission("network:write"),
  validate(idParamSchema, "params"),
  asyncHandler(async (req, res) => {
    sendData(res, await service.releaseIp((req.validatedParams as { id: string }).id, actor(req), req));
  }),
);

networkRouter.delete(
  "/ip-addresses/:id",
  requirePermission("network:delete"),
  validate(idParamSchema, "params"),
  asyncHandler(async (req, res) => {
    await service.deleteIpAddress((req.validatedParams as { id: string }).id, actor(req), req);
    sendNoContent(res);
  }),
);
