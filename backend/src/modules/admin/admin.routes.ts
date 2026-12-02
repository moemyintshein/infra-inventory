import { Router } from "express";
import { z } from "zod";
import { SYSTEM_SETTING_KEYS } from "@infravault/shared";
import { asyncHandler } from "../../middleware/error-handler";
import { validate } from "../../middleware/validate";
import { requirePermission } from "../../middleware/auth";
import { sendData, sendNoContent, sendPaginated } from "../../lib/http";
import { prisma } from "../../lib/prisma";
import { NotFoundError } from "../../lib/errors";
import { recordAudit } from "../../lib/audit";
import { contains } from "../../lib/query";
import { buildMeta } from "@infravault/shared";
import { SETTING_DEFAULTS } from "../../lib/settings";

export const adminRouter = Router();

// ---------------------------------------------------------------------------
// System settings
// ---------------------------------------------------------------------------

adminRouter.get(
  "/settings",
  requirePermission("setting:manage"),
  asyncHandler(async (_req, res) => {
    const rows = await prisma.systemSetting.findMany({ orderBy: { key: "asc" } });
    const byKey = new Map(rows.map((row) => [row.key, row]));
    const settings = SETTING_DEFAULTS.map((definition) => {
      const existing = byKey.get(definition.key);
      return {
        key: definition.key,
        value: existing?.value ?? definition.value,
        description: existing?.description ?? definition.description,
        updatedAt: existing?.updatedAt ?? null,
        source: existing ? "database" : "default",
      };
    });
    for (const row of rows) {
      if (!settings.some((setting) => setting.key === row.key)) {
        settings.push({ key: row.key, value: row.value, description: row.description ?? "", updatedAt: row.updatedAt, source: "database" });
      }
    }
    sendData(res, settings);
  }),
);

const settingValueSchema: Record<string, z.ZodType> = {
  [SYSTEM_SETTING_KEYS.assetUniqueness]: z.enum(["assetTag", "serialNumber", "hostname", "assetTagOrSerial"]),
  [SYSTEM_SETTING_KEYS.discoveryOverwriteManual]: z.boolean(),
  [SYSTEM_SETTING_KEYS.retentionAssets]: z.number().int().min(1).max(3650),
  [SYSTEM_SETTING_KEYS.sessionIdleTimeout]: z.number().int().min(5).max(1440),
  [SYSTEM_SETTING_KEYS.otpPolicy]: z.enum(["off", "optional", "admins", "all"]),
  [SYSTEM_SETTING_KEYS.otpIssuer]: z.string().trim().min(1).max(100),
};

adminRouter.patch(
  "/settings/:key",
  requirePermission("setting:manage"),
  validate(z.object({ key: z.string().min(1).max(100) }), "params"),
  validate(z.object({ value: z.unknown(), description: z.string().max(500).optional() })),
  asyncHandler(async (req, res) => {
    const key = (req.validatedParams as { key: string }).key;
    const body = req.validatedBody as { value: unknown; description?: string };

    const validator = settingValueSchema[key];
    if (!validator) throw new NotFoundError("Setting");
    const parsed = validator.safeParse(body.value);
    if (!parsed.success) {
      res.status(422).json({
        error: { code: "VALIDATION_ERROR", message: "Invalid value for this setting", details: parsed.error.issues, requestId: req.id },
      });
      return;
    }

    const setting = await prisma.systemSetting.upsert({
      where: { key },
      create: { key, value: parsed.data as never, description: body.description ?? null, updatedById: req.user!.id },
      update: { value: parsed.data as never, description: body.description, updatedById: req.user!.id },
    });

    await recordAudit({
      action: "setting.updated",
      entityType: "systemSetting",
      entityId: setting.id,
      changes: { key, value: parsed.data },
      actor: { id: req.user!.id, email: req.user!.email },
      req,
    });
    sendData(res, setting);
  }),
);

// ---------------------------------------------------------------------------
// Audit logs
// ---------------------------------------------------------------------------

const auditQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
  action: z.string().optional(),
  entityType: z.string().optional(),
  entityId: z.string().optional(),
  actorId: z.string().uuid().optional(),
  from: z.string().optional(),
  to: z.string().optional(),
  q: z.string().trim().max(200).optional(),
});

adminRouter.get(
  "/audit-logs",
  requirePermission("audit:read"),
  validate(auditQuerySchema, "query"),
  asyncHandler(async (req, res) => {
    const q = req.validatedQuery as z.infer<typeof auditQuerySchema>;
    const where = {
      ...(q.action ? { action: contains(q.action) } : {}),
      ...(q.entityType ? { entityType: q.entityType } : {}),
      ...(q.entityId ? { entityId: q.entityId } : {}),
      ...(q.actorId ? { actorId: q.actorId } : {}),
      ...(q.from || q.to
        ? { createdAt: { ...(q.from ? { gte: new Date(q.from) } : {}), ...(q.to ? { lte: new Date(q.to) } : {}) } }
        : {}),
      ...(q.q ? { OR: [{ actorEmail: contains(q.q) }, { action: contains(q.q) }, { entityType: contains(q.q) }] } : {}),
    };

    const [total, items] = await prisma.$transaction([
      prisma.auditLog.count({ where }),
      prisma.auditLog.findMany({
        where,
        include: { actor: { select: { id: true, email: true, firstName: true, lastName: true } } },
        orderBy: { createdAt: "desc" },
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
      }),
    ]);
    sendPaginated(res, items, buildMeta(total, q.page, q.pageSize));
  }),
);

// ---------------------------------------------------------------------------
// Notifications
// ---------------------------------------------------------------------------

adminRouter.get(
  "/notifications",
  requireAuthRead(),
  validate(z.object({ unreadOnly: z.enum(["true", "false"]).optional(), limit: z.coerce.number().int().min(1).max(100).default(30) }), "query"),
  asyncHandler(async (req, res) => {
    const q = req.validatedQuery as { unreadOnly?: string; limit: number };
    const items = await prisma.notification.findMany({
      where: {
        OR: [{ userId: req.user!.id }, { userId: null }],
        ...(q.unreadOnly === "true" ? { isRead: false } : {}),
      },
      orderBy: { createdAt: "desc" },
      take: q.limit,
    });
    const unread = await prisma.notification.count({
      where: { OR: [{ userId: req.user!.id }, { userId: null }], isRead: false },
    });
    sendData(res, { items, unread });
  }),
);

adminRouter.post(
  "/notifications/:id/read",
  requireAuthRead(),
  validate(z.object({ id: z.string().uuid() }), "params"),
  asyncHandler(async (req, res) => {
    const id = (req.validatedParams as { id: string }).id;
    const notification = await prisma.notification.findFirst({ where: { id, OR: [{ userId: req.user!.id }, { userId: null }] } });
    if (!notification) throw new NotFoundError("Notification");
    sendData(res, await prisma.notification.update({ where: { id }, data: { isRead: true, readAt: new Date() } }));
  }),
);

adminRouter.post(
  "/notifications/read-all",
  requireAuthRead(),
  asyncHandler(async (req, res) => {
    await prisma.notification.updateMany({
      where: { OR: [{ userId: req.user!.id }, { userId: null }], isRead: false },
      data: { isRead: true, readAt: new Date() },
    });
    sendNoContent(res);
  }),
);

function requireAuthRead() {
  // Notifications are personal: any authenticated user may read their own.
  return requirePermission("notification:manage", "dashboard:read");
}
