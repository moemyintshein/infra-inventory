import { Router } from "express";
import type { Request } from "express";
import { z } from "zod";
import {
  idParamSchema,
  kubernetesClusterCreateSchema,
  kubernetesClusterUpdateSchema,
  kubernetesNodeCreateSchema,
  kubernetesNodeUpdateSchema,
  kubernetesWorkloadCreateSchema,
  kubernetesWorkloadUpdateSchema,
} from "@infravault/shared";
import { asyncHandler } from "../../middleware/error-handler";
import { validate } from "../../middleware/validate";
import { requirePermission } from "../../middleware/auth";
import { sendCreated, sendData, sendNoContent, sendPaginated } from "../../lib/http";
import * as service from "./kubernetes.service";

export const kubernetesRouter = Router();

function actor(req: Request) {
  return { id: req.user!.id, email: req.user!.email };
}

function deleteAssetFlag(req: Request): boolean {
  const value = req.query.deleteAsset;
  return value === "true" || value === "1";
}

const read = requirePermission("kubernetes:read");
const write = requirePermission("kubernetes:write");
const remove = requirePermission("kubernetes:delete");

const pageQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(25),
  q: z.string().trim().max(200).optional(),
  clusterId: z.string().uuid().optional(),
  namespace: z.string().trim().max(253).optional(),
  status: z.string().trim().max(50).optional(),
  kind: z.string().trim().max(50).optional(),
  phase: z.string().trim().max(50).optional(),
});

type PageQuery = z.infer<typeof pageQuerySchema>;

// ---------------------------------------------------------------------------
// Clusters
// ---------------------------------------------------------------------------

kubernetesRouter.get(
  "/clusters",
  read,
  asyncHandler(async (_req, res) => {
    sendData(res, await service.listClusters());
  }),
);

kubernetesRouter.get(
  "/clusters/:id",
  read,
  validate(idParamSchema, "params"),
  asyncHandler(async (req, res) => {
    sendData(res, await service.getCluster((req.validatedParams as { id: string }).id));
  }),
);

kubernetesRouter.post(
  "/clusters",
  write,
  validate(kubernetesClusterCreateSchema),
  asyncHandler(async (req, res) => {
    sendCreated(res, await service.createCluster(req.validatedBody as Record<string, unknown>, actor(req), req));
  }),
);

kubernetesRouter.patch(
  "/clusters/:id",
  write,
  validate(idParamSchema, "params"),
  validate(kubernetesClusterUpdateSchema),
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

kubernetesRouter.delete(
  "/clusters/:id",
  remove,
  validate(idParamSchema, "params"),
  asyncHandler(async (req, res) => {
    await service.deleteCluster(
      (req.validatedParams as { id: string }).id,
      { deleteAsset: deleteAssetFlag(req) },
      actor(req),
      req,
    );
    sendNoContent(res);
  }),
);

// ---------------------------------------------------------------------------
// Module-only records
// ---------------------------------------------------------------------------

kubernetesRouter.get(
  "/namespaces",
  read,
  validate(z.object({ clusterId: z.string().uuid().optional() }), "query"),
  asyncHandler(async (req, res) => {
    const query = req.validatedQuery as { clusterId?: string };
    sendData(res, await service.listNamespaces(query.clusterId));
  }),
);

kubernetesRouter.get(
  "/namespace-names",
  read,
  validate(z.object({ clusterId: z.string().uuid().optional() }), "query"),
  asyncHandler(async (req, res) => {
    const query = req.validatedQuery as { clusterId?: string };
    sendData(res, await service.listNamespaceNames(query.clusterId));
  }),
);

kubernetesRouter.get(
  "/pods",
  read,
  validate(pageQuerySchema, "query"),
  asyncHandler(async (req, res) => {
    const result = await service.listPods(req.validatedQuery as PageQuery);
    sendPaginated(res, result.items as never[], result.meta);
  }),
);

kubernetesRouter.get(
  "/services",
  read,
  validate(pageQuerySchema, "query"),
  asyncHandler(async (req, res) => {
    const result = await service.listServices(req.validatedQuery as PageQuery);
    sendPaginated(res, result.items as never[], result.meta);
  }),
);

kubernetesRouter.get(
  "/ingresses",
  read,
  validate(pageQuerySchema, "query"),
  asyncHandler(async (req, res) => {
    const result = await service.listIngresses(req.validatedQuery as PageQuery);
    sendPaginated(res, result.items as never[], result.meta);
  }),
);

kubernetesRouter.get(
  "/persistent-volumes",
  read,
  validate(pageQuerySchema, "query"),
  asyncHandler(async (req, res) => {
    const result = await service.listPersistentVolumes(req.validatedQuery as PageQuery);
    sendPaginated(res, result.items as never[], result.meta);
  }),
);

kubernetesRouter.get(
  "/persistent-volume-claims",
  read,
  validate(pageQuerySchema, "query"),
  asyncHandler(async (req, res) => {
    const result = await service.listPersistentVolumeClaims(req.validatedQuery as PageQuery);
    sendPaginated(res, result.items as never[], result.meta);
  }),
);

// ---------------------------------------------------------------------------
// Nodes
// ---------------------------------------------------------------------------

kubernetesRouter.get(
  "/nodes",
  read,
  validate(pageQuerySchema, "query"),
  asyncHandler(async (req, res) => {
    const result = await service.listNodes(req.validatedQuery as PageQuery);
    sendPaginated(res, result.items as never[], result.meta);
  }),
);

kubernetesRouter.post(
  "/nodes",
  write,
  validate(kubernetesNodeCreateSchema),
  asyncHandler(async (req, res) => {
    sendCreated(res, await service.createNode(req.validatedBody as Record<string, unknown>, actor(req), req));
  }),
);

kubernetesRouter.patch(
  "/nodes/:id",
  write,
  validate(idParamSchema, "params"),
  validate(kubernetesNodeUpdateSchema),
  asyncHandler(async (req, res) => {
    sendData(
      res,
      await service.updateNode(
        (req.validatedParams as { id: string }).id,
        req.validatedBody as Record<string, unknown>,
        actor(req),
        req,
      ),
    );
  }),
);

kubernetesRouter.delete(
  "/nodes/:id",
  remove,
  validate(idParamSchema, "params"),
  asyncHandler(async (req, res) => {
    await service.deleteNode(
      (req.validatedParams as { id: string }).id,
      { deleteAsset: deleteAssetFlag(req) },
      actor(req),
      req,
    );
    sendNoContent(res);
  }),
);

// ---------------------------------------------------------------------------
// Workloads
// ---------------------------------------------------------------------------

kubernetesRouter.get(
  "/workloads",
  read,
  validate(pageQuerySchema, "query"),
  asyncHandler(async (req, res) => {
    const result = await service.listWorkloads(req.validatedQuery as PageQuery);
    sendPaginated(res, result.items as never[], result.meta);
  }),
);

kubernetesRouter.post(
  "/workloads",
  write,
  validate(kubernetesWorkloadCreateSchema),
  asyncHandler(async (req, res) => {
    sendCreated(res, await service.createWorkload(req.validatedBody as Record<string, unknown>, actor(req), req));
  }),
);

kubernetesRouter.patch(
  "/workloads/:id",
  write,
  validate(idParamSchema, "params"),
  validate(kubernetesWorkloadUpdateSchema),
  asyncHandler(async (req, res) => {
    sendData(
      res,
      await service.updateWorkload(
        (req.validatedParams as { id: string }).id,
        req.validatedBody as Record<string, unknown>,
        actor(req),
        req,
      ),
    );
  }),
);

kubernetesRouter.delete(
  "/workloads/:id",
  remove,
  validate(idParamSchema, "params"),
  asyncHandler(async (req, res) => {
    await service.deleteWorkload(
      (req.validatedParams as { id: string }).id,
      { deleteAsset: deleteAssetFlag(req) },
      actor(req),
      req,
    );
    sendNoContent(res);
  }),
);
