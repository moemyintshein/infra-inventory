import { z } from "zod";

/** List query contract shared by every collection endpoint. */
export const listQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(25),
  sort: z
    .string()
    .trim()
    .regex(/^[A-Za-z][A-Za-z0-9_]*:(asc|desc)$/, "Sort must look like field:asc or field:desc")
    .optional(),
  q: z.string().trim().max(200).optional(),
});

export type ListQuery = z.infer<typeof listQuerySchema>;

export interface ListMeta {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface Paginated<T> {
  data: T[];
  meta: ListMeta;
}

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    details?: unknown;
    requestId?: string;
  };
}

export const idParamSchema = z.object({ id: z.string().uuid("Invalid identifier") });

export const bulkIdsSchema = z.object({
  ids: z.array(z.string().uuid()).min(1, "Select at least one record").max(500),
});

export const bulkAssetActionSchema = bulkIdsSchema.extend({
  action: z.enum([
    "archive",
    "restore",
    "delete",
    "setStatus",
    "setEnvironment",
    "setLocation",
    "setOwner",
    "clearOwner",
    "addTags",
    "removeTags",
  ]),
  value: z.string().optional(),
  tagIds: z.array(z.string().uuid()).max(20).optional(),
});

/** Parses `filter[field]=value` style query params into a plain object. */
export function parseFilters(query: Record<string, unknown>): Record<string, string> {
  const filters: Record<string, string> = {};
  for (const [key, value] of Object.entries(query)) {
    const match = /^filter\[(.+)\]$/.exec(key);
    if (match && match[1] && typeof value === "string" && value !== "") {
      filters[match[1]] = value;
    }
  }
  return filters;
}

export function buildMeta(total: number, page: number, pageSize: number): ListMeta {
  return { page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) };
}

export const SYSTEM_SETTING_KEYS = {
  assetUniqueness: "assets.uniqueness",
  sessionIdleTimeout: "security.sessionIdleTimeoutMinutes",
  retentionAssets: "retention.archivedAssetsDays",
  retentionPurgeEnabled: "retention.purgeEnabled",
  discoveryOverwriteManual: "discovery.allowOverwriteManualFields",
  discoveryStaleDays: "discovery.staleDays",
  otpPolicy: "security.otpPolicy",
  otpIssuer: "security.otpIssuer",
} as const;
