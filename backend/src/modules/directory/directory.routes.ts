import { Router } from "express";
import { z } from "zod";
import { asyncHandler } from "../../middleware/error-handler";
import { validate } from "../../middleware/validate";
import { requirePermission } from "../../middleware/auth";
import { sendData } from "../../lib/http";
import { getDirectoryConfigView, saveDirectoryConfig, testDirectory } from "./directory.service";

export const directoryRouter = Router();

const directoryConfigSchema = z.object({
  enabled: z.boolean().optional(),
  url: z.string().trim().max(500).optional(),
  baseDn: z.string().trim().max(500).optional(),
  bindDn: z.string().trim().max(500).optional(),
  bindPassword: z.string().max(4000).optional(),
  userFilter: z.string().trim().max(1000).optional(),
  startTls: z.boolean().optional(),
  tlsRejectUnauthorized: z.boolean().optional(),
  caCertificate: z.string().max(20000).nullable().optional(),
  jitProvision: z.boolean().optional(),
  defaultRoleId: z.string().uuid().nullable().optional(),
  groupMappings: z
    .array(
      z.object({
        groupDn: z.string().trim().min(1).max(500),
        roleId: z.string().uuid(),
      }),
    )
    .optional(),
});

directoryRouter.get(
  "/config",
  requirePermission("setting:manage"),
  asyncHandler(async (_req, res) => {
    sendData(res, await getDirectoryConfigView());
  }),
);

directoryRouter.patch(
  "/config",
  requirePermission("setting:manage"),
  validate(directoryConfigSchema),
  asyncHandler(async (req, res) => {
    sendData(
      res,
      await saveDirectoryConfig(
        req.validatedBody as never,
        { id: req.user!.id, email: req.user!.email },
        req,
      ),
    );
  }),
);

directoryRouter.post(
  "/test",
  requirePermission("setting:manage"),
  validate(
    z.object({
      login: z.string().trim().max(255).optional(),
      password: z.string().max(4000).optional(),
    }),
  ),
  asyncHandler(async (req, res) => {
    sendData(res, await testDirectory(req.validatedBody as { login?: string; password?: string }));
  }),
);
