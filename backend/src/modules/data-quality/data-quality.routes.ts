import { Router } from "express";
import { z } from "zod";
import { asyncHandler } from "../../middleware/error-handler";
import { validate } from "../../middleware/validate";
import { requirePermission } from "../../middleware/auth";
import { sendData, sendPaginated } from "../../lib/http";
import {
  DATA_QUALITY_ISSUES,
  getDataQualitySummary,
  listDataQualityIssues,
  listDuplicateGroups,
  type DataQualityIssueKey,
} from "./data-quality.service";

export const dataQualityRouter = Router();

const issueKeys = DATA_QUALITY_ISSUES.map((issue) => issue.key) as [DataQualityIssueKey, ...DataQualityIssueKey[]];
const pagingSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(25),
});

dataQualityRouter.get(
  "/summary",
  requirePermission("asset:read"),
  asyncHandler(async (_req, res) => {
    sendData(res, await getDataQualitySummary());
  }),
);

dataQualityRouter.get(
  "/issues/:key",
  requirePermission("asset:read"),
  validate(z.object({ key: z.enum(issueKeys) }), "params"),
  validate(pagingSchema, "query"),
  asyncHandler(async (req, res) => {
    const key = (req.validatedParams as { key: DataQualityIssueKey }).key;
    const { page, pageSize } = req.validatedQuery as { page: number; pageSize: number };
    const result = await listDataQualityIssues(key, page, pageSize);
    sendPaginated(res, result.items, result.meta);
  }),
);

dataQualityRouter.get(
  "/duplicates",
  requirePermission("asset:read"),
  validate(pagingSchema, "query"),
  asyncHandler(async (req, res) => {
    const { page, pageSize } = req.validatedQuery as { page: number; pageSize: number };
    const result = await listDuplicateGroups(page, pageSize);
    sendPaginated(res, result.items, result.meta);
  }),
);
