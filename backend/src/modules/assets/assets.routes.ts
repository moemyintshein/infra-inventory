import { Router } from "express";
import { z } from "zod";
import { assetArchiveSchema, assetCreateSchema, assetUpdateSchema, bulkAssetActionSchema, idParamSchema } from "@infravault/shared";
import { asyncHandler } from "../../middleware/error-handler";
import { validate } from "../../middleware/validate";
import { requirePermission } from "../../middleware/auth";
import { sendCreated, sendData, sendNoContent, sendPaginated } from "../../lib/http";
import { ForbiddenError } from "../../lib/errors";
import {
  archiveAsset,
  bulkUpdateAssets,
  createAsset,
  deleteAsset,
  getAssetOrThrow,
  listAssetAudit,
  listAssets,
  lookupAssets,
  restoreAsset,
  updateAsset,
} from "./assets.service";
import { getAssetCustomFields, setAssetCustomFields } from "../custom-fields/custom-fields.service";
import { customFieldValuesSchema } from "@infravault/shared";
import { assetUpload, resolveStoredPath } from "../../lib/uploads";
import {
  addAssetAttachment,
  deleteAssetAttachment,
  getAssetAttachment,
  listAssetAttachments,
} from "./attachments.service";

export const assetsRouter = Router();

const assetQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(25),
  sort: z.string().optional(),
  q: z.string().trim().max(200).optional(),
  assetTypeId: z.string().uuid().optional(),
  category: z.string().optional(),
  environmentId: z.string().uuid().optional(),
  locationId: z.string().uuid().optional(),
  rackId: z.string().uuid().optional(),
  status: z.string().optional(),
  source: z.string().optional(),
  owner: z.string().optional(),
  archived: z.enum(["true", "false", "all"]).optional(),
  unowned: z.enum(["true", "false"]).optional(),
  staleDays: z.coerce.number().int().min(1).max(3650).optional(),
  tags: z.string().trim().max(1000).optional(),
  tagMode: z.enum(["any", "all"]).optional(),
});

function actor(req: import("express").Request) {
  return { id: req.user!.id, email: req.user!.email };
}

assetsRouter.get(
  "/",
  requirePermission("asset:read"),
  validate(assetQuerySchema, "query"),
  asyncHandler(async (req, res) => {
    const q = req.validatedQuery as z.infer<typeof assetQuerySchema>;
    const result = await listAssets({
      page: q.page,
      pageSize: q.pageSize,
      sort: q.sort,
      q: q.q,
      assetTypeId: q.assetTypeId,
      category: q.category,
      environmentId: q.environmentId,
      locationId: q.locationId,
      rackId: q.rackId,
      status: q.status,
      source: q.source,
      owner: q.owner,
      archived: q.archived === "all" ? undefined : q.archived === undefined ? false : q.archived === "true",
      unowned: q.unowned === "true",
      staleDays: q.staleDays,
      tagIds: q.tags?.split(",").map((tag) => tag.trim()).filter(Boolean),
      tagMode: q.tagMode,
    });
    sendPaginated(res, result.items, result.meta);
  }),
);

assetsRouter.get(
  "/lookup",
  requirePermission("asset:read"),
  validate(
    z.object({
      q: z.string().trim().max(200).optional(),
      limit: z.coerce.number().int().min(1).max(10_000).default(10_000),
    }),
    "query",
  ),
  asyncHandler(async (req, res) => {
    const { q, limit } = req.validatedQuery as { q?: string; limit: number };
    sendData(res, await lookupAssets(q, limit));
  }),
);

assetsRouter.get(
  "/:id",
  requirePermission("asset:read"),
  validate(idParamSchema, "params"),
  asyncHandler(async (req, res) => {
    const includeDeleted = (req.query.includeDeleted as string | undefined) === "true";
    sendData(res, await getAssetOrThrow((req.validatedParams as { id: string }).id, includeDeleted));
  }),
);

assetsRouter.get(
  "/:id/audit",
  requirePermission("asset:read"),
  validate(idParamSchema, "params"),
  validate(z.object({ page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(200).default(25) }), "query"),
  asyncHandler(async (req, res) => {
    const q = req.validatedQuery as { page: number; pageSize: number };
    const result = await listAssetAudit((req.validatedParams as { id: string }).id, q.page, q.pageSize);
    sendPaginated(res, result.items, result.meta);
  }),
);

assetsRouter.get(
  "/:id/custom-fields",
  requirePermission("asset:read"),
  validate(idParamSchema, "params"),
  asyncHandler(async (req, res) => {
    sendData(res, await getAssetCustomFields((req.validatedParams as { id: string }).id));
  }),
);

assetsRouter.put(
  "/:id/custom-fields",
  requirePermission("asset:write"),
  validate(idParamSchema, "params"),
  validate(customFieldValuesSchema),
  asyncHandler(async (req, res) => {
    const body = req.validatedBody as { values: Record<string, unknown> };
    sendData(
      res,
      await setAssetCustomFields(
        (req.validatedParams as { id: string }).id,
        body.values,
        actor(req),
        req,
      ),
    );
  }),
);

assetsRouter.get(
  "/:id/attachments",
  requirePermission("asset:read"),
  validate(idParamSchema, "params"),
  asyncHandler(async (req, res) => {
    sendData(res, await listAssetAttachments((req.validatedParams as { id: string }).id));
  }),
);

assetsRouter.post(
  "/:id/attachments",
  requirePermission("asset:write"),
  validate(idParamSchema, "params"),
  assetUpload().single("file"),
  asyncHandler(async (req, res) => {
    if (!req.file) {
      res.status(422).json({ error: { code: "VALIDATION_ERROR", message: "A file is required", requestId: req.id } });
      return;
    }
    sendCreated(
      res,
      await addAssetAttachment((req.validatedParams as { id: string }).id, req.file, actor(req), req),
    );
  }),
);

assetsRouter.get(
  "/:id/attachments/:attachmentId/download",
  requirePermission("asset:read"),
  validate(z.object({ id: z.string().uuid(), attachmentId: z.string().uuid() }), "params"),
  asyncHandler(async (req, res) => {
    const params = req.validatedParams as { id: string; attachmentId: string };
    const attachment = await getAssetAttachment(params.id, params.attachmentId);
    res.download(resolveStoredPath(attachment.storagePath), attachment.filename);
  }),
);

assetsRouter.delete(
  "/:id/attachments/:attachmentId",
  requirePermission("asset:write"),
  validate(z.object({ id: z.string().uuid(), attachmentId: z.string().uuid() }), "params"),
  asyncHandler(async (req, res) => {
    const params = req.validatedParams as { id: string; attachmentId: string };
    await deleteAssetAttachment(params.id, params.attachmentId, actor(req), req);
    sendNoContent(res);
  }),
);

assetsRouter.post(
  "/",
  requirePermission("asset:write"),
  validate(assetCreateSchema),
  asyncHandler(async (req, res) => {
    const asset = await createAsset(req.validatedBody as never, actor(req), req);
    sendCreated(res, asset);
  }),
);

assetsRouter.patch(
  "/:id",
  requirePermission("asset:write"),
  validate(idParamSchema, "params"),
  validate(assetUpdateSchema),
  asyncHandler(async (req, res) => {
    const asset = await updateAsset(
      (req.validatedParams as { id: string }).id,
      req.validatedBody as never,
      actor(req),
      req,
    );
    sendData(res, asset);
  }),
);

assetsRouter.post(
  "/:id/archive",
  requirePermission("asset:write"),
  validate(idParamSchema, "params"),
  validate(assetArchiveSchema),
  asyncHandler(async (req, res) => {
    const body = req.validatedBody as { reason?: string };
    sendData(
      res,
      await archiveAsset((req.validatedParams as { id: string }).id, body.reason, actor(req), req),
    );
  }),
);

assetsRouter.post(
  "/:id/restore",
  requirePermission("asset:write"),
  validate(idParamSchema, "params"),
  asyncHandler(async (req, res) => {
    sendData(res, await restoreAsset((req.validatedParams as { id: string }).id, actor(req), req));
  }),
);

assetsRouter.delete(
  "/:id",
  requirePermission("asset:delete"),
  validate(idParamSchema, "params"),
  asyncHandler(async (req, res) => {
    await deleteAsset((req.validatedParams as { id: string }).id, actor(req), req);
    sendNoContent(res);
  }),
);

assetsRouter.post(
  "/bulk",
  requirePermission("asset:write"),
  validate(bulkAssetActionSchema),
  asyncHandler(async (req, res) => {
    const body = req.validatedBody as {
      ids: string[];
      action:
        | "archive"
        | "restore"
        | "delete"
        | "setStatus"
        | "setEnvironment"
        | "setLocation"
        | "setOwner"
        | "clearOwner"
        | "addTags"
        | "removeTags";
      value?: string;
      tagIds?: string[];
    };
    if (body.action === "delete" && !req.user!.permissions.includes("asset:delete")) {
      throw new ForbiddenError("You do not have permission to delete assets");
    }
    sendData(res, await bulkUpdateAssets(body, actor(req), req));
  }),
);
