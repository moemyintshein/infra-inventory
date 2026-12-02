import { Router } from "express";
import {
  credentialCreateSchema,
  credentialUpdateSchema,
  idParamSchema,
  integrationCreateSchema,
  integrationUpdateSchema,
} from "@infravault/shared";
import { asyncHandler } from "../../middleware/error-handler";
import { validate } from "../../middleware/validate";
import { requirePermission } from "../../middleware/auth";
import { sendCreated, sendData, sendNoContent } from "../../lib/http";
import * as service from "./integrations.service";

export const integrationsRouter = Router();

function actor(req: import("express").Request) {
  return { id: req.user!.id, email: req.user!.email };
}

integrationsRouter.get(
  "/",
  requirePermission("integration:read"),
  asyncHandler(async (_req, res) => {
    sendData(res, await service.listIntegrations());
  }),
);

// Credentials ---------------------------------------------------------------

integrationsRouter.get(
  "/credentials",
  requirePermission("integration:write"),
  asyncHandler(async (_req, res) => {
    sendData(res, await service.listCredentials());
  }),
);

integrationsRouter.post(
  "/credentials",
  requirePermission("integration:write"),
  validate(credentialCreateSchema),
  asyncHandler(async (req, res) => {
    sendCreated(res, await service.createCredential(req.validatedBody as Record<string, unknown>, actor(req), req));
  }),
);

integrationsRouter.patch(
  "/credentials/:id",
  requirePermission("integration:write"),
  validate(idParamSchema, "params"),
  validate(credentialUpdateSchema),
  asyncHandler(async (req, res) => {
    sendData(
      res,
      await service.updateCredential(
        (req.validatedParams as { id: string }).id,
        req.validatedBody as Record<string, unknown>,
        actor(req),
        req,
      ),
    );
  }),
);

integrationsRouter.delete(
  "/credentials/:id",
  requirePermission("integration:write"),
  validate(idParamSchema, "params"),
  asyncHandler(async (req, res) => {
    await service.deleteCredential((req.validatedParams as { id: string }).id, actor(req), req);
    sendNoContent(res);
  }),
);

integrationsRouter.get(
  "/:id/inventory-summary",
  requirePermission("integration:read"),
  validate(idParamSchema, "params"),
  asyncHandler(async (req, res) => {
    sendData(res, await service.getInventorySummary((req.validatedParams as { id: string }).id));
  }),
);

integrationsRouter.get(
  "/:id",
  requirePermission("integration:read"),
  validate(idParamSchema, "params"),
  asyncHandler(async (req, res) => {
    sendData(res, await service.getIntegration((req.validatedParams as { id: string }).id));
  }),
);

integrationsRouter.post(
  "/",
  requirePermission("integration:write"),
  validate(integrationCreateSchema),
  asyncHandler(async (req, res) => {
    sendCreated(res, await service.createIntegration(req.validatedBody as Record<string, unknown>, actor(req), req));
  }),
);

integrationsRouter.patch(
  "/:id",
  requirePermission("integration:write"),
  validate(idParamSchema, "params"),
  validate(integrationUpdateSchema),
  asyncHandler(async (req, res) => {
    sendData(
      res,
      await service.updateIntegration(
        (req.validatedParams as { id: string }).id,
        req.validatedBody as Record<string, unknown>,
        actor(req),
        req,
      ),
    );
  }),
);

integrationsRouter.delete(
  "/:id",
  requirePermission("integration:write"),
  validate(idParamSchema, "params"),
  asyncHandler(async (req, res) => {
    await service.deleteIntegration((req.validatedParams as { id: string }).id, actor(req), req);
    sendNoContent(res);
  }),
);

integrationsRouter.post(
  "/:id/test",
  requirePermission("integration:write"),
  validate(idParamSchema, "params"),
  asyncHandler(async (req, res) => {
    sendData(res, await service.testIntegration((req.validatedParams as { id: string }).id));
  }),
);
