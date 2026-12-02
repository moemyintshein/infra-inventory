import { Router } from "express";
import { createRoleSchema, idParamSchema, updateRoleSchema } from "@infravault/shared";
import { asyncHandler } from "../../middleware/error-handler";
import { validate } from "../../middleware/validate";
import { requirePermission } from "../../middleware/auth";
import { sendCreated, sendData, sendNoContent } from "../../lib/http";
import { createRole, deleteRole, getRole, listPermissions, listRoles, updateRole } from "./roles.service";

export const rolesRouter = Router();

rolesRouter.get(
  "/",
  requirePermission("role:manage", "user:manage"),
  asyncHandler(async (_req, res) => {
    sendData(res, await listRoles());
  }),
);

rolesRouter.get(
  "/permissions",
  requirePermission("role:manage", "user:manage"),
  asyncHandler(async (_req, res) => {
    sendData(res, await listPermissions());
  }),
);

rolesRouter.get(
  "/:id",
  requirePermission("role:manage"),
  validate(idParamSchema, "params"),
  asyncHandler(async (req, res) => {
    sendData(res, await getRole((req.validatedParams as { id: string }).id));
  }),
);

rolesRouter.post(
  "/",
  requirePermission("role:manage"),
  validate(createRoleSchema),
  asyncHandler(async (req, res) => {
    const role = await createRole(req.validatedBody as never, { id: req.user!.id, email: req.user!.email }, req);
    sendCreated(res, role);
  }),
);

rolesRouter.patch(
  "/:id",
  requirePermission("role:manage"),
  validate(idParamSchema, "params"),
  validate(updateRoleSchema),
  asyncHandler(async (req, res) => {
    const role = await updateRole(
      (req.validatedParams as { id: string }).id,
      req.validatedBody as never,
      { id: req.user!.id, email: req.user!.email },
      req,
    );
    sendData(res, role);
  }),
);

rolesRouter.delete(
  "/:id",
  requirePermission("role:manage"),
  validate(idParamSchema, "params"),
  asyncHandler(async (req, res) => {
    await deleteRole((req.validatedParams as { id: string }).id, { id: req.user!.id, email: req.user!.email }, req);
    sendNoContent(res);
  }),
);
