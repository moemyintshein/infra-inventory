import { buildMeta, listQuerySchema, type ListMeta, type ListQuery } from "@infravault/shared";

export type SortDirection = "asc" | "desc";
export type OrderBy = Record<string, SortDirection>;

export interface PageParams {
  skip: number;
  take: number;
  page: number;
  pageSize: number;
}

/** Parses and validates the shared list query contract (page/pageSize/sort/q). */
export function parseListQuery(query: unknown): ListQuery {
  return listQuerySchema.parse(query ?? {});
}

export function pageParams(query: ListQuery): PageParams {
  return {
    skip: (query.page - 1) * query.pageSize,
    take: query.pageSize,
    page: query.page,
    pageSize: query.pageSize,
  };
}

/**
 * Converts `field:dir` into a Prisma orderBy object, restricted to an
 * allowlist so user input can never reference arbitrary/unknown columns.
 */
export function buildOrderBy(
  sort: string | undefined,
  allowed: string[],
  fallback: OrderBy = { createdAt: "desc" },
): OrderBy {
  if (!sort) return fallback;
  const [field, direction] = sort.split(":");
  if (!field || !direction || !allowed.includes(field)) return fallback;
  return { [field]: direction === "asc" ? "asc" : "desc" };
}

export function metaFor(total: number, page: number, pageSize: number): ListMeta {
  return buildMeta(total, page, pageSize);
}

/** Case-insensitive `contains` filter for PostgreSQL. */
export function contains(value: string): { contains: string; mode: "insensitive" } {
  return { contains: value, mode: "insensitive" };
}

export function asStringFilter(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : undefined;
}

export function asBoolFilter(value: unknown): boolean | undefined {
  if (value === "true" || value === true) return true;
  if (value === "false" || value === false) return false;
  return undefined;
}

/** Ensures a relation filter includes soft-delete awareness for linked assets. */
export const activeAssetWhere = { deletedAt: null } as const;
