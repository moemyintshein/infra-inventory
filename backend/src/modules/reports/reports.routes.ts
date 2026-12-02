import { Router } from "express";
import { z } from "zod";
import { asyncHandler } from "../../middleware/error-handler";
import { validate } from "../../middleware/validate";
import { requirePermission } from "../../middleware/auth";
import { sendData } from "../../lib/http";
import { sendExportFile } from "../../lib/export";
import { exportReport, listReports, runReport } from "./reports.service";

export const reportsRouter = Router();

reportsRouter.get(
  "/",
  requirePermission("report:read"),
  asyncHandler(async (_req, res) => {
    sendData(res, listReports());
  }),
);

reportsRouter.get(
  "/:key",
  requirePermission("report:read"),
  validate(z.object({ key: z.string().min(1).max(100) }), "params"),
  asyncHandler(async (req, res) => {
    sendData(res, await runReport((req.validatedParams as { key: string }).key));
  }),
);

reportsRouter.get(
  "/:key/export",
  requirePermission("export:run"),
  validate(z.object({ key: z.string().min(1).max(100) }), "params"),
  validate(z.object({ format: z.enum(["csv", "xlsx"]).default("csv") }), "query"),
  asyncHandler(async (req, res) => {
    const key = (req.validatedParams as { key: string }).key;
    const format = (req.validatedQuery as { format: "csv" | "xlsx" }).format;
    const file = await exportReport(key, format);
    sendExportFile(res, file);
  }),
);
