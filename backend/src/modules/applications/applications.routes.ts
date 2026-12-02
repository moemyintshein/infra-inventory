import { Router } from "express";
import type { Request } from "express";
import { z } from "zod";
import {
  applicationCreateSchema,
  applicationDependencySchema,
  applicationServerSchema,
  applicationUpdateSchema,
  applicationUrlSchema,
  idParamSchema,
} from "@infravault/shared";
import { asyncHandler } from "../../middleware/error-handler";
import { validate } from "../../middleware/validate";
import { requirePermission } from "../../middleware/auth";
import { sendCreated, sendData, sendNoContent, sendPaginated } from "../../lib/http";
import * as service from "./applications.service";

export const applicationsRouter = Router();

const listSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(25),
  sort: z.string().optional(),
  q: z.string().trim().max(200).optional(),
  environmentId: z.string().uuid().optional(),
  status: z.string().optional(),
  criticality: z.string().optional(),
  category: z.string().optional(),
  owner: z.string().optional(),
});

function actor(req: Request) {
  return { id: req.user!.id, email: req.user!.email };
}

applicationsRouter.get(
  "/",
  requirePermission("application:read"),
  validate(listSchema, "query"),
  asyncHandler(async (req, res) => {
    const result = await service.listApplications(req.validatedQuery as never);
    sendPaginated(res, result.items, result.meta);
  }),
);

applicationsRouter.get(
  "/:id",
  requirePermission("application:read"),
  validate(idParamSchema, "params"),
  asyncHandler(async (req, res) => {
    sendData(res, await service.getApplication((req.validatedParams as { id: string }).id));
  }),
);

applicationsRouter.post(
  "/",
  requirePermission("application:write"),
  validate(applicationCreateSchema),
  asyncHandler(async (req, res) => {
    sendCreated(res, await service.createApplication(req.validatedBody as Record<string, unknown>, actor(req), req));
  }),
);

applicationsRouter.patch(
  "/:id",
  requirePermission("application:write"),
  validate(idParamSchema, "params"),
  validate(applicationUpdateSchema),
  asyncHandler(async (req, res) => {
    sendData(
      res,
      await service.updateApplication(
        (req.validatedParams as { id: string }).id,
        req.validatedBody as Record<string, unknown>,
        actor(req),
        req,
      ),
    );
  }),
);

applicationsRouter.delete(
  "/:id",
  requirePermission("application:delete"),
  validate(idParamSchema, "params"),
  asyncHandler(async (req, res) => {
    await service.deleteApplication((req.validatedParams as { id: string }).id, actor(req), req);
    sendNoContent(res);
  }),
);

applicationsRouter.post(
  "/:id/servers",
  requirePermission("application:write"),
  validate(idParamSchema, "params"),
  validate(applicationServerSchema),
  asyncHandler(async (req, res) => {
    sendCreated(
      res,
      await service.addApplicationServer(
        (req.validatedParams as { id: string }).id,
        req.validatedBody as never,
        actor(req),
        req,
      ),
    );
  }),
);

applicationsRouter.delete(
  "/:id/servers/:linkId",
  requirePermission("application:write"),
  validate(z.object({ id: z.string().uuid(), linkId: z.string().uuid() }), "params"),
  asyncHandler(async (req, res) => {
    const params = req.validatedParams as { id: string; linkId: string };
    await service.removeApplicationServer(params.id, params.linkId, actor(req), req);
    sendNoContent(res);
  }),
);

applicationsRouter.post(
  "/:id/urls",
  requirePermission("application:write"),
  validate(idParamSchema, "params"),
  validate(applicationUrlSchema),
  asyncHandler(async (req, res) => {
    sendCreated(
      res,
      await service.addApplicationUrl(
        (req.validatedParams as { id: string }).id,
        req.validatedBody as never,
        actor(req),
        req,
      ),
    );
  }),
);

applicationsRouter.delete(
  "/:id/urls/:urlId",
  requirePermission("application:write"),
  validate(z.object({ id: z.string().uuid(), urlId: z.string().uuid() }), "params"),
  asyncHandler(async (req, res) => {
    const params = req.validatedParams as { id: string; urlId: string };
    await service.removeApplicationUrl(params.id, params.urlId, actor(req), req);
    sendNoContent(res);
  }),
);

applicationsRouter.post(
  "/:id/dependencies",
  requirePermission("application:write"),
  validate(idParamSchema, "params"),
  validate(applicationDependencySchema),
  asyncHandler(async (req, res) => {
    sendCreated(
      res,
      await service.addApplicationDependency(
        (req.validatedParams as { id: string }).id,
        req.validatedBody as never,
        actor(req),
        req,
      ),
    );
  }),
);

applicationsRouter.delete(
  "/:id/dependencies/:dependencyId",
  requirePermission("application:write"),
  validate(z.object({ id: z.string().uuid(), dependencyId: z.string().uuid() }), "params"),
  asyncHandler(async (req, res) => {
    const params = req.validatedParams as { id: string; dependencyId: string };
    await service.removeApplicationDependency(params.id, params.dependencyId, actor(req), req);
    sendNoContent(res);
  }),
);
