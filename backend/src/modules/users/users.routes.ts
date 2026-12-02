import { Router } from "express";
import { z } from "zod";
import { createUserSchema, idParamSchema, resetPasswordSchema, updateUserSchema } from "@infravault/shared";
import { asyncHandler } from "../../middleware/error-handler";
import { validate } from "../../middleware/validate";
import { requirePermission } from "../../middleware/auth";
import { sendCreated, sendData, sendNoContent, sendPaginated } from "../../lib/http";
import { createUser, deleteUser, getUser, listUsers, resetUserPassword, updateUser } from "./users.service";
import { resetUserOtp } from "../auth/otp.service";

export const usersRouter = Router();

const filterSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(25),
  q: z.string().trim().max(200).optional(),
  isActive: z.enum(["true", "false"]).optional(),
  roleId: z.string().uuid().optional(),
});

usersRouter.get(
  "/",
  requirePermission("user:manage"),
  validate(filterSchema, "query"),
  asyncHandler(async (req, res) => {
    const q = req.validatedQuery as z.infer<typeof filterSchema>;
    const result = await listUsers({
      page: q.page,
      pageSize: q.pageSize,
      q: q.q,
      isActive: q.isActive === undefined ? undefined : q.isActive === "true",
      roleId: q.roleId,
    });
    sendPaginated(res, result.items, result.meta);
  }),
);

usersRouter.get(
  "/:id",
  requirePermission("user:manage"),
  validate(idParamSchema, "params"),
  asyncHandler(async (req, res) => {
    sendData(res, await getUser((req.validatedParams as { id: string }).id));
  }),
);

usersRouter.post(
  "/",
  requirePermission("user:manage"),
  validate(createUserSchema),
  asyncHandler(async (req, res) => {
    const user = await createUser(req.validatedBody as never, { id: req.user!.id, email: req.user!.email }, req);
    sendCreated(res, user);
  }),
);

usersRouter.patch(
  "/:id",
  requirePermission("user:manage"),
  validate(idParamSchema, "params"),
  validate(updateUserSchema),
  asyncHandler(async (req, res) => {
    const user = await updateUser(
      (req.validatedParams as { id: string }).id,
      req.validatedBody as never,
      { id: req.user!.id, email: req.user!.email },
      req,
    );
    sendData(res, user);
  }),
);

usersRouter.post(
  "/:id/reset-password",
  requirePermission("user:manage"),
  validate(idParamSchema, "params"),
  validate(resetPasswordSchema),
  asyncHandler(async (req, res) => {
    const body = req.validatedBody as { newPassword: string; mustChangePassword?: boolean };
    await resetUserPassword(
      (req.validatedParams as { id: string }).id,
      body.newPassword,
      body.mustChangePassword ?? true,
      { id: req.user!.id, email: req.user!.email },
      req,
    );
    sendNoContent(res);
  }),
);

usersRouter.post(
  "/:id/mfa/reset",
  requirePermission("user:manage"),
  validate(idParamSchema, "params"),
  asyncHandler(async (req, res) => {
    await resetUserOtp(
      (req.validatedParams as { id: string }).id,
      { id: req.user!.id, email: req.user!.email },
      req,
    );
    sendNoContent(res);
  }),
);

usersRouter.delete(
  "/:id",
  requirePermission("user:manage"),
  validate(idParamSchema, "params"),
  asyncHandler(async (req, res) => {
    await deleteUser((req.validatedParams as { id: string }).id, { id: req.user!.id, email: req.user!.email }, req);
    sendNoContent(res);
  }),
);
