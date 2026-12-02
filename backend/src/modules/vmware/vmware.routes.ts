import { Router } from "express";
import type { Request } from "express";
import { z } from "zod";
import {
  clusterCreateSchema,
  clusterUpdateSchema,
  datacenterCreateSchema,
  datacenterUpdateSchema,
  datastoreCreateSchema,
  datastoreUpdateSchema,
  hypervisorCreateSchema,
  hypervisorUpdateSchema,
  idParamSchema,
  virtualMachineCreateSchema,
  virtualMachineUpdateSchema,
  virtualizationManagerCreateSchema,
  virtualizationManagerUpdateSchema,
} from "@infravault/shared";
import { asyncHandler } from "../../middleware/error-handler";
import { validate } from "../../middleware/validate";
import { requirePermission } from "../../middleware/auth";
import { sendCreated, sendData, sendNoContent, sendPaginated } from "../../lib/http";
import * as service from "./vmware.service";

export const vmwareRouter = Router();

/**
 * VMware inventory. Records can be entered manually from the UI and are later
 * adopted by the discovery adapters (Phase 3) using MoRef / BIOS UUID matching.
 * Deleting a VMware record never deletes its asset unless explicitly requested
 * with `?deleteAsset=true`, because the asset is the CMDB hub.
 */

function actor(req: Request) {
  return { id: req.user!.id, email: req.user!.email };
}

function deleteAssetFlag(req: Request): boolean {
  const value = req.query.deleteAsset;
  return value === "true" || value === "1";
}

const read = requirePermission("vmware:read");
const write = requirePermission("vmware:write");
const remove = requirePermission("vmware:delete");

// ---------------------------------------------------------------------------
// Read
// ---------------------------------------------------------------------------

vmwareRouter.get(
  "/managers",
  read,
  asyncHandler(async (_req, res) => {
    sendData(res, await service.listManagers());
  }),
);

vmwareRouter.get(
  "/datacenters",
  read,
  asyncHandler(async (_req, res) => {
    sendData(res, await service.listDatacenters());
  }),
);

vmwareRouter.get(
  "/clusters",
  read,
  asyncHandler(async (_req, res) => {
    sendData(res, await service.listClusters());
  }),
);

vmwareRouter.get(
  "/hosts",
  read,
  asyncHandler(async (_req, res) => {
    sendData(res, await service.listHosts());
  }),
);

const vmQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(25),
  q: z.string().trim().max(200).optional(),
  powerState: z.string().optional(),
  clusterId: z.string().uuid().optional(),
  hypervisorId: z.string().uuid().optional(),
});

vmwareRouter.get(
  "/virtual-machines",
  read,
  validate(vmQuerySchema, "query"),
  asyncHandler(async (req, res) => {
    const result = await service.listVirtualMachines(req.validatedQuery as z.infer<typeof vmQuerySchema>);
    sendPaginated(res, result.items as never[], result.meta);
  }),
);

vmwareRouter.get(
  "/datastores",
  read,
  asyncHandler(async (_req, res) => {
    sendData(res, await service.listDatastores());
  }),
);

vmwareRouter.get(
  "/datastores/:id",
  read,
  validate(z.object({ id: z.string().uuid() }), "params"),
  asyncHandler(async (req, res) => {
    sendData(res, await service.getDatastore((req.validatedParams as { id: string }).id));
  }),
);

vmwareRouter.get(
  "/unlinked-assets",
  read,
  asyncHandler(async (_req, res) => {
    sendData(res, await service.listUnlinkedAssets());
  }),
);

// ---------------------------------------------------------------------------
// vCenter managers
// ---------------------------------------------------------------------------

vmwareRouter.post(
  "/managers",
  write,
  validate(virtualizationManagerCreateSchema),
  asyncHandler(async (req, res) => {
    sendCreated(res, await service.createManager(req.validatedBody as Record<string, unknown>, actor(req), req));
  }),
);

vmwareRouter.patch(
  "/managers/:id",
  write,
  validate(idParamSchema, "params"),
  validate(virtualizationManagerUpdateSchema),
  asyncHandler(async (req, res) => {
    sendData(
      res,
      await service.updateManager(
        (req.validatedParams as { id: string }).id,
        req.validatedBody as Record<string, unknown>,
        actor(req),
        req,
      ),
    );
  }),
);

vmwareRouter.delete(
  "/managers/:id",
  remove,
  validate(idParamSchema, "params"),
  asyncHandler(async (req, res) => {
    await service.deleteManager((req.validatedParams as { id: string }).id, actor(req), req);
    sendNoContent(res);
  }),
);

// ---------------------------------------------------------------------------
// Datacenters
// ---------------------------------------------------------------------------

vmwareRouter.post(
  "/datacenters",
  write,
  validate(datacenterCreateSchema),
  asyncHandler(async (req, res) => {
    sendCreated(res, await service.createDatacenter(req.validatedBody as Record<string, unknown>, actor(req), req));
  }),
);

vmwareRouter.patch(
  "/datacenters/:id",
  write,
  validate(idParamSchema, "params"),
  validate(datacenterUpdateSchema),
  asyncHandler(async (req, res) => {
    sendData(
      res,
      await service.updateDatacenter(
        (req.validatedParams as { id: string }).id,
        req.validatedBody as Record<string, unknown>,
        actor(req),
        req,
      ),
    );
  }),
);

vmwareRouter.delete(
  "/datacenters/:id",
  remove,
  validate(idParamSchema, "params"),
  asyncHandler(async (req, res) => {
    await service.deleteDatacenter((req.validatedParams as { id: string }).id, actor(req), req);
    sendNoContent(res);
  }),
);

// ---------------------------------------------------------------------------
// Clusters
// ---------------------------------------------------------------------------

vmwareRouter.post(
  "/clusters",
  write,
  validate(clusterCreateSchema),
  asyncHandler(async (req, res) => {
    sendCreated(res, await service.createCluster(req.validatedBody as Record<string, unknown>, actor(req), req));
  }),
);

vmwareRouter.patch(
  "/clusters/:id",
  write,
  validate(idParamSchema, "params"),
  validate(clusterUpdateSchema),
  asyncHandler(async (req, res) => {
    sendData(
      res,
      await service.updateCluster(
        (req.validatedParams as { id: string }).id,
        req.validatedBody as Record<string, unknown>,
        actor(req),
        req,
      ),
    );
  }),
);

vmwareRouter.delete(
  "/clusters/:id",
  remove,
  validate(idParamSchema, "params"),
  asyncHandler(async (req, res) => {
    await service.deleteCluster((req.validatedParams as { id: string }).id, actor(req), req);
    sendNoContent(res);
  }),
);

// ---------------------------------------------------------------------------
// ESXi hosts
// ---------------------------------------------------------------------------

vmwareRouter.post(
  "/hosts",
  write,
  validate(hypervisorCreateSchema),
  asyncHandler(async (req, res) => {
    sendCreated(res, await service.createHost(req.validatedBody as Record<string, unknown>, actor(req), req));
  }),
);

vmwareRouter.patch(
  "/hosts/:id",
  write,
  validate(idParamSchema, "params"),
  validate(hypervisorUpdateSchema),
  asyncHandler(async (req, res) => {
    sendData(
      res,
      await service.updateHost(
        (req.validatedParams as { id: string }).id,
        req.validatedBody as Record<string, unknown>,
        actor(req),
        req,
      ),
    );
  }),
);

vmwareRouter.delete(
  "/hosts/:id",
  remove,
  validate(idParamSchema, "params"),
  asyncHandler(async (req, res) => {
    await service.deleteHost(
      (req.validatedParams as { id: string }).id,
      { deleteAsset: deleteAssetFlag(req) },
      actor(req),
      req,
    );
    sendNoContent(res);
  }),
);

// ---------------------------------------------------------------------------
// Virtual machines
// ---------------------------------------------------------------------------

vmwareRouter.post(
  "/virtual-machines",
  write,
  validate(virtualMachineCreateSchema),
  asyncHandler(async (req, res) => {
    sendCreated(res, await service.createVirtualMachine(req.validatedBody as Record<string, unknown>, actor(req), req));
  }),
);

vmwareRouter.patch(
  "/virtual-machines/:id",
  write,
  validate(idParamSchema, "params"),
  validate(virtualMachineUpdateSchema),
  asyncHandler(async (req, res) => {
    sendData(
      res,
      await service.updateVirtualMachine(
        (req.validatedParams as { id: string }).id,
        req.validatedBody as Record<string, unknown>,
        actor(req),
        req,
      ),
    );
  }),
);

vmwareRouter.delete(
  "/virtual-machines/:id",
  remove,
  validate(idParamSchema, "params"),
  asyncHandler(async (req, res) => {
    await service.deleteVirtualMachine(
      (req.validatedParams as { id: string }).id,
      { deleteAsset: deleteAssetFlag(req) },
      actor(req),
      req,
    );
    sendNoContent(res);
  }),
);

// ---------------------------------------------------------------------------
// Datastores
// ---------------------------------------------------------------------------

vmwareRouter.post(
  "/datastores",
  write,
  validate(datastoreCreateSchema),
  asyncHandler(async (req, res) => {
    sendCreated(res, await service.createDatastore(req.validatedBody as Record<string, unknown>, actor(req), req));
  }),
);

vmwareRouter.patch(
  "/datastores/:id",
  write,
  validate(idParamSchema, "params"),
  validate(datastoreUpdateSchema),
  asyncHandler(async (req, res) => {
    sendData(
      res,
      await service.updateDatastore(
        (req.validatedParams as { id: string }).id,
        req.validatedBody as Record<string, unknown>,
        actor(req),
        req,
      ),
    );
  }),
);

vmwareRouter.delete(
  "/datastores/:id",
  remove,
  validate(idParamSchema, "params"),
  asyncHandler(async (req, res) => {
    await service.deleteDatastore((req.validatedParams as { id: string }).id, actor(req), req);
    sendNoContent(res);
  }),
);
