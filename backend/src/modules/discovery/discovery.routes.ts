import { Router } from "express";
import { z } from "zod";
import { discoveryRunSchema, discoveryScheduleSchema, discoveryScheduleUpdateSchema, idParamSchema } from "@infravault/shared";
import { asyncHandler } from "../../middleware/error-handler";
import { validate } from "../../middleware/validate";
import { requirePermission } from "../../middleware/auth";
import { sendData, sendNoContent } from "../../lib/http";
import { getDiscoveryJob, listDiscoveryJobs } from "../integrations/integrations.service";
import {
  cancelDiscoveryJob,
  createDiscoveryJob,
  createDiscoverySchedule,
  deleteDiscoverySchedule,
  listDiscoverySchedules,
  listSupportedProviders,
  updateDiscoverySchedule,
} from "./discovery.service";

export const discoveryRouter = Router();

discoveryRouter.get(
  "/providers",
  requirePermission("discovery:read"),
  asyncHandler(async (_req, res) => {
    sendData(res, listSupportedProviders());
  }),
);

discoveryRouter.get(
  "/schedules",
  requirePermission("discovery:read"),
  asyncHandler(async (_req, res) => {
    sendData(res, await listDiscoverySchedules());
  }),
);

discoveryRouter.post(
  "/schedules",
  requirePermission("discovery:run"),
  validate(discoveryScheduleSchema),
  asyncHandler(async (req, res) => {
    const body = req.validatedBody as { integrationId: string; cronExpression: string; timezone: string; isEnabled: boolean };
    const schedule = await createDiscoverySchedule(body, { id: req.user!.id, email: req.user!.email }, req);
    res.status(201).json({ data: schedule });
  }),
);

discoveryRouter.patch(
  "/schedules/:id",
  requirePermission("discovery:run"),
  validate(idParamSchema, "params"),
  validate(discoveryScheduleUpdateSchema),
  asyncHandler(async (req, res) => {
    const schedule = await updateDiscoverySchedule(
      (req.validatedParams as { id: string }).id,
      req.validatedBody as { cronExpression?: string; timezone?: string; isEnabled?: boolean },
      { id: req.user!.id, email: req.user!.email },
      req,
    );
    sendData(res, schedule);
  }),
);

discoveryRouter.delete(
  "/schedules/:id",
  requirePermission("discovery:run"),
  validate(idParamSchema, "params"),
  asyncHandler(async (req, res) => {
    await deleteDiscoverySchedule(
      (req.validatedParams as { id: string }).id,
      { id: req.user!.id, email: req.user!.email },
      req,
    );
    sendNoContent(res);
  }),
);

discoveryRouter.get(
  "/jobs",
  requirePermission("discovery:read"),
  validate(
    z.object({
      page: z.coerce.number().int().min(1).default(1),
      pageSize: z.coerce.number().int().min(1).max(200).default(25),
      status: z.string().optional(),
      source: z.string().optional(),
      integrationId: z.string().uuid().optional(),
    }),
    "query",
  ),
  asyncHandler(async (req, res) => {
    const q = req.validatedQuery as {
      page: number;
      pageSize: number;
      status?: string;
      source?: string;
      integrationId?: string;
    };
    const result = await listDiscoveryJobs(q);
    const totalPages = Math.max(1, Math.ceil(result.total / q.pageSize));
    res.status(200).json({
      data: result.items,
      meta: { page: q.page, pageSize: q.pageSize, total: result.total, totalPages },
    });
  }),
);

discoveryRouter.get(
  "/jobs/:id",
  requirePermission("discovery:read"),
  validate(idParamSchema, "params"),
  asyncHandler(async (req, res) => {
    sendData(res, await getDiscoveryJob((req.validatedParams as { id: string }).id));
  }),
);

discoveryRouter.post(
  "/jobs",
  requirePermission("discovery:run"),
  validate(discoveryRunSchema),
  asyncHandler(async (req, res) => {
    const body = req.validatedBody as { integrationId: string; mode: "full" | "incremental" | "dry_run" };
    const job = await createDiscoveryJob(body, { id: req.user!.id, email: req.user!.email }, req);
    res.status(202).json({ data: job });
  }),
);

discoveryRouter.post(
  "/jobs/:id/cancel",
  requirePermission("discovery:run"),
  validate(idParamSchema, "params"),
  asyncHandler(async (req, res) => {
    const job = await cancelDiscoveryJob(
      (req.validatedParams as { id: string }).id,
      { id: req.user!.id, email: req.user!.email },
      req,
    );
    sendData(res, job);
  }),
);
