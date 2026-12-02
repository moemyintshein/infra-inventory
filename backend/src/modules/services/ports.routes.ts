import { Router } from "express";
import type { Request } from "express";
import { z } from "zod";
import { idParamSchema, portCreateSchema, portUpdateSchema, webServiceSchema } from "@infravault/shared";
import { asyncHandler } from "../../middleware/error-handler";
import { validate } from "../../middleware/validate";
import { requirePermission } from "../../middleware/auth";
import { sendCreated, sendData, sendNoContent, sendPaginated } from "../../lib/http";
import * as service from "./services.service";

export const portsRouter = Router();
export const webServicesRouter = Router();

function actor(req: Request) {
  return { id: req.user!.id, email: req.user!.email };
}

const portListSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(500).default(50),
  q: z.string().trim().max(200).optional(),
  portNumber: z.coerce.number().int().min(1).max(65535).optional(),
  protocol: z.string().optional(),
  serviceName: z.string().optional(),
  source: z.string().optional(),
  assetId: z.string().uuid().optional(),
  listeningStatus: z.string().optional(),
  isFirewallRule: z.enum(["true", "false"]).optional(),
});

portsRouter.get(
  "/",
  requirePermission("port:read"),
  validate(portListSchema, "query"),
  asyncHandler(async (req, res) => {
    const q = req.validatedQuery as z.infer<typeof portListSchema>;
    const result = await service.listPorts({
      ...q,
      isFirewallRule: q.isFirewallRule === undefined ? undefined : q.isFirewallRule === "true",
    });
    sendPaginated(res, result.items as never[], result.meta);
  }),
);

portsRouter.post(
  "/",
  requirePermission("port:write"),
  validate(portCreateSchema),
  asyncHandler(async (req, res) => {
    sendCreated(res, await service.createPort(req.validatedBody as Record<string, unknown>, actor(req), req));
  }),
);

portsRouter.patch(
  "/:id",
  requirePermission("port:write"),
  validate(idParamSchema, "params"),
  validate(portUpdateSchema),
  asyncHandler(async (req, res) => {
    sendData(
      res,
      await service.updatePort(
        (req.validatedParams as { id: string }).id,
        req.validatedBody as Record<string, unknown>,
        actor(req),
        req,
      ),
    );
  }),
);

portsRouter.delete(
  "/:id",
  requirePermission("port:delete"),
  validate(idParamSchema, "params"),
  asyncHandler(async (req, res) => {
    await service.deletePort((req.validatedParams as { id: string }).id, actor(req), req);
    sendNoContent(res);
  }),
);

webServicesRouter.get(
  "/",
  requirePermission("application:read"),
  validate(
    z.object({
      q: z.string().trim().max(200).optional(),
      applicationId: z.string().uuid().optional(),
      protocol: z.string().optional(),
      environmentId: z.string().uuid().optional(),
    }),
    "query",
  ),
  asyncHandler(async (req, res) => {
    sendData(res, await service.listWebServices(req.validatedQuery as never));
  }),
);

webServicesRouter.post(
  "/",
  requirePermission("application:write"),
  validate(webServiceSchema),
  asyncHandler(async (req, res) => {
    sendCreated(res, await service.createWebService(req.validatedBody as Record<string, unknown>, actor(req), req));
  }),
);

webServicesRouter.patch(
  "/:id",
  requirePermission("application:write"),
  validate(idParamSchema, "params"),
  validate(webServiceSchema.partial()),
  asyncHandler(async (req, res) => {
    sendData(
      res,
      await service.updateWebService(
        (req.validatedParams as { id: string }).id,
        req.validatedBody as Record<string, unknown>,
        actor(req),
        req,
      ),
    );
  }),
);

webServicesRouter.delete(
  "/:id",
  requirePermission("application:delete"),
  validate(idParamSchema, "params"),
  asyncHandler(async (req, res) => {
    await service.deleteWebService((req.validatedParams as { id: string }).id, actor(req), req);
    sendNoContent(res);
  }),
);
