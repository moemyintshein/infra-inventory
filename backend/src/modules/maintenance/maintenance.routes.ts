import { Router } from "express";
import type { Request } from "express";
import { z } from "zod";
import { idParamSchema, maintenanceCreateSchema, maintenanceUpdateSchema } from "@infravault/shared";
import { asyncHandler } from "../../middleware/error-handler";
import { validate } from "../../middleware/validate";
import { requirePermission } from "../../middleware/auth";
import { sendCreated, sendData, sendNoContent, sendPaginated } from "../../lib/http";
import { maintenanceUpload, resolveStoredPath } from "../../lib/uploads";
import * as service from "./maintenance.service";

export const maintenanceRouter = Router();

const listSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(25),
  sort: z.string().optional(),
  q: z.string().trim().max(200).optional(),
  assetId: z.string().uuid().optional(),
  type: z.string().optional(),
  result: z.string().optional(),
  from: z.string().optional(),
  to: z.string().optional(),
  upcoming: z.enum(["true", "false"]).optional(),
});

function actor(req: Request) {
  return { id: req.user!.id, email: req.user!.email };
}

maintenanceRouter.get(
  "/",
  requirePermission("maintenance:read"),
  validate(listSchema, "query"),
  asyncHandler(async (req, res) => {
    const q = req.validatedQuery as z.infer<typeof listSchema>;
    const result = await service.listMaintenance({ ...q, upcoming: q.upcoming === "true" });
    sendPaginated(res, result.items as never[], result.meta);
  }),
);

maintenanceRouter.get(
  "/:id",
  requirePermission("maintenance:read"),
  validate(idParamSchema, "params"),
  asyncHandler(async (req, res) => {
    sendData(res, await service.getMaintenance((req.validatedParams as { id: string }).id));
  }),
);

maintenanceRouter.post(
  "/",
  requirePermission("maintenance:write"),
  validate(maintenanceCreateSchema),
  asyncHandler(async (req, res) => {
    sendCreated(res, await service.createMaintenance(req.validatedBody as Record<string, unknown>, actor(req), req));
  }),
);

maintenanceRouter.patch(
  "/:id",
  requirePermission("maintenance:write"),
  validate(idParamSchema, "params"),
  validate(maintenanceUpdateSchema),
  asyncHandler(async (req, res) => {
    sendData(
      res,
      await service.updateMaintenance(
        (req.validatedParams as { id: string }).id,
        req.validatedBody as Record<string, unknown>,
        actor(req),
        req,
      ),
    );
  }),
);

maintenanceRouter.delete(
  "/:id",
  requirePermission("maintenance:delete"),
  validate(idParamSchema, "params"),
  asyncHandler(async (req, res) => {
    await service.deleteMaintenance((req.validatedParams as { id: string }).id, actor(req), req);
    sendNoContent(res);
  }),
);

maintenanceRouter.post(
  "/:id/attachments",
  requirePermission("maintenance:write"),
  validate(idParamSchema, "params"),
  maintenanceUpload().single("file"),
  asyncHandler(async (req, res) => {
    if (!req.file) {
      res.status(422).json({ error: { code: "VALIDATION_ERROR", message: "A file is required", requestId: req.id } });
      return;
    }
    sendCreated(res, await service.addAttachment((req.validatedParams as { id: string }).id, req.file, actor(req), req));
  }),
);

maintenanceRouter.get(
  "/:id/attachments/:attachmentId/download",
  requirePermission("maintenance:read"),
  validate(z.object({ id: z.string().uuid(), attachmentId: z.string().uuid() }), "params"),
  asyncHandler(async (req, res) => {
    const params = req.validatedParams as { id: string; attachmentId: string };
    const attachment = await service.getAttachment(params.id, params.attachmentId);
    res.download(resolveStoredPath(attachment.storagePath), attachment.filename);
  }),
);

maintenanceRouter.delete(
  "/:id/attachments/:attachmentId",
  requirePermission("maintenance:delete"),
  validate(z.object({ id: z.string().uuid(), attachmentId: z.string().uuid() }), "params"),
  asyncHandler(async (req, res) => {
    const params = req.validatedParams as { id: string; attachmentId: string };
    await service.deleteAttachment(params.id, params.attachmentId, actor(req), req);
    sendNoContent(res);
  }),
);
