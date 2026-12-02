import { Router } from "express";
import { z } from "zod";
import { asyncHandler } from "../../middleware/error-handler";
import { validate } from "../../middleware/validate";
import { requirePermission } from "../../middleware/auth";
import { sendData } from "../../lib/http";
import { getCapacityHistory, getCharts, getDashboard, getRecentActivity, getSummary } from "./dashboard.service";

export const dashboardRouter = Router();

const filterSchema = z.object({
  environmentId: z.string().uuid().optional(),
  locationId: z.string().uuid().optional(),
  assetTypeId: z.string().uuid().optional(),
  status: z.string().optional(),
});

dashboardRouter.get(
  "/",
  requirePermission("dashboard:read"),
  validate(filterSchema, "query"),
  asyncHandler(async (req, res) => {
    sendData(res, await getDashboard(req.validatedQuery as z.infer<typeof filterSchema>));
  }),
);

dashboardRouter.get(
  "/summary",
  requirePermission("dashboard:read"),
  validate(filterSchema, "query"),
  asyncHandler(async (req, res) => {
    sendData(res, await getSummary(req.validatedQuery as z.infer<typeof filterSchema>));
  }),
);

dashboardRouter.get(
  "/charts",
  requirePermission("dashboard:read"),
  validate(filterSchema, "query"),
  asyncHandler(async (req, res) => {
    sendData(res, await getCharts(req.validatedQuery as z.infer<typeof filterSchema>));
  }),
);

dashboardRouter.get(
  "/recent",
  requirePermission("dashboard:read"),
  validate(filterSchema, "query"),
  asyncHandler(async (req, res) => {
    sendData(res, await getRecentActivity(req.validatedQuery as z.infer<typeof filterSchema>));
  }),
);

dashboardRouter.get(
  "/capacity-history",
  requirePermission("dashboard:read", "storage:read"),
  validate(
    z.object({
      entityType: z.enum(["storage_system", "storage_pool", "storage_volume", "datastore", "asset"]),
      entityId: z.string().uuid(),
      days: z.coerce.number().int().min(1).max(365).default(30),
    }),
    "query",
  ),
  asyncHandler(async (req, res) => {
    const q = req.validatedQuery as { entityType: string; entityId: string; days: number };
    sendData(res, await getCapacityHistory(q.entityType, q.entityId, q.days));
  }),
);
