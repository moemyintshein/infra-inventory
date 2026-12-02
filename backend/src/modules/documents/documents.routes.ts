import { Router } from "express";
import type { Request } from "express";
import { z } from "zod";
import { documentCreateSchema, documentUpdateSchema, idParamSchema } from "@infravault/shared";
import { asyncHandler } from "../../middleware/error-handler";
import { validate } from "../../middleware/validate";
import { requirePermission } from "../../middleware/auth";
import { sendCreated, sendData, sendNoContent, sendPaginated } from "../../lib/http";
import { documentUpload, resolveStoredPath } from "../../lib/uploads";
import * as service from "./documents.service";

export const documentsRouter = Router();

const listSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(25),
  sort: z.string().optional(),
  q: z.string().trim().max(200).optional(),
  category: z.string().optional(),
  tag: z.string().optional(),
  environmentId: z.string().uuid().optional(),
  relatedAssetId: z.string().uuid().optional(),
  ownerId: z.string().uuid().optional(),
});

function actor(req: Request) {
  return { id: req.user!.id, email: req.user!.email };
}

documentsRouter.get(
  "/",
  requirePermission("document:read"),
  validate(listSchema, "query"),
  asyncHandler(async (req, res) => {
    const result = await service.listDocuments(req.validatedQuery as never);
    sendPaginated(res, result.items as never[], result.meta);
  }),
);

documentsRouter.get(
  "/tags",
  requirePermission("document:read"),
  asyncHandler(async (_req, res) => {
    sendData(res, await service.listDocumentTags());
  }),
);

documentsRouter.get(
  "/:id",
  requirePermission("document:read"),
  validate(idParamSchema, "params"),
  asyncHandler(async (req, res) => {
    sendData(res, await service.getDocument((req.validatedParams as { id: string }).id));
  }),
);

documentsRouter.get(
  "/:id/versions",
  requirePermission("document:read"),
  validate(idParamSchema, "params"),
  asyncHandler(async (req, res) => {
    sendData(res, await service.listVersions((req.validatedParams as { id: string }).id));
  }),
);

documentsRouter.post(
  "/",
  requirePermission("document:write"),
  validate(documentCreateSchema),
  asyncHandler(async (req, res) => {
    sendCreated(res, await service.createDocument(req.validatedBody as Record<string, unknown>, actor(req), req));
  }),
);

documentsRouter.patch(
  "/:id",
  requirePermission("document:write"),
  validate(idParamSchema, "params"),
  validate(documentUpdateSchema),
  asyncHandler(async (req, res) => {
    sendData(
      res,
      await service.updateDocument(
        (req.validatedParams as { id: string }).id,
        req.validatedBody as Record<string, unknown>,
        actor(req),
        req,
      ),
    );
  }),
);

documentsRouter.delete(
  "/:id",
  requirePermission("document:delete"),
  validate(idParamSchema, "params"),
  asyncHandler(async (req, res) => {
    await service.deleteDocument((req.validatedParams as { id: string }).id, actor(req), req);
    sendNoContent(res);
  }),
);

documentsRouter.post(
  "/:id/attachments",
  requirePermission("document:write"),
  validate(idParamSchema, "params"),
  documentUpload().single("file"),
  asyncHandler(async (req, res) => {
    if (!req.file) {
      res.status(422).json({ error: { code: "VALIDATION_ERROR", message: "A file is required", requestId: req.id } });
      return;
    }
    sendCreated(res, await service.addAttachment((req.validatedParams as { id: string }).id, req.file, actor(req), req));
  }),
);

documentsRouter.get(
  "/:id/attachments/:attachmentId/download",
  requirePermission("document:read"),
  validate(z.object({ id: z.string().uuid(), attachmentId: z.string().uuid() }), "params"),
  asyncHandler(async (req, res) => {
    const params = req.validatedParams as { id: string; attachmentId: string };
    const attachment = await service.getAttachment(params.id, params.attachmentId);
    res.download(resolveStoredPath(attachment.storagePath), attachment.filename);
  }),
);

documentsRouter.delete(
  "/:id/attachments/:attachmentId",
  requirePermission("document:delete"),
  validate(z.object({ id: z.string().uuid(), attachmentId: z.string().uuid() }), "params"),
  asyncHandler(async (req, res) => {
    const params = req.validatedParams as { id: string; attachmentId: string };
    await service.deleteAttachment(params.id, params.attachmentId, actor(req), req);
    sendNoContent(res);
  }),
);
