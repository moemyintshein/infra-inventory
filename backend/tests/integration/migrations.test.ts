import { afterAll, describe, expect, it } from "vitest";
import { prisma } from "../helpers";

afterAll(async () => {
  await prisma.$disconnect();
});

describe("database migrations", () => {
  it("applies every migration and records it", async () => {
    const rows = await prisma.$queryRaw<Array<{ migration_name: string; finished_at: Date | null }>>`
      SELECT migration_name, finished_at FROM "_prisma_migrations" ORDER BY started_at ASC
    `;
    expect(rows.length).toBeGreaterThanOrEqual(3);
    expect(rows.every((row) => row.finished_at !== null)).toBe(true);
  });

  it("creates the core inventory tables", async () => {
    const rows = await prisma.$queryRaw<Array<{ tablename: string }>>`
      SELECT tablename FROM pg_tables WHERE schemaname = 'public'
    `;
    const tables = new Set(rows.map((row) => row.tablename));
    for (const table of [
      "users",
      "roles",
      "permissions",
      "user_roles",
      "refresh_tokens",
      "assets",
      "asset_types",
      "applications",
      "storage_systems",
      "storage_pools",
      "storage_volumes",
      "network_devices",
      "ip_addresses",
      "asset_relationships",
      "discovery_jobs",
      "documents",
      "document_versions",
      "maintenance_records",
      "audit_logs",
      "import_jobs",
    ]) {
      expect(tables.has(table), `expected table ${table}`).toBe(true);
    }
  });

  it("enforces soft-delete aware uniqueness with partial indexes", async () => {
    const rows = await prisma.$queryRaw<Array<{ indexname: string }>>`
      SELECT indexname FROM pg_indexes WHERE schemaname = 'public'
    `;
    const indexes = new Set(rows.map((row) => row.indexname));
    expect(indexes.has("assets_asset_tag_active_key")).toBe(true);
    expect(indexes.has("assets_serial_number_active_key")).toBe(true);
    expect(indexes.has("documents_slug_active_key")).toBe(true);
    expect(indexes.has("assets_hostname_trgm_idx")).toBe(true);
  });

  it("has no active asset-backed records whose asset was deleted", async () => {
    // The repair migration and the deletion cascade guarantee this invariant.
    const storageGhosts = await prisma.$queryRaw<Array<{ count: bigint }>>`
      SELECT count(*)::bigint AS count
      FROM "storage_systems" s
      JOIN "assets" a ON a."id" = s."asset_id"
      WHERE s."deleted_at" IS NULL AND a."deleted_at" IS NOT NULL
    `;
    expect(Number(storageGhosts[0]?.count ?? 0)).toBe(0);

    const networkGhosts = await prisma.$queryRaw<Array<{ count: bigint }>>`
      SELECT count(*)::bigint AS count
      FROM "network_devices" n
      JOIN "assets" a ON a."id" = n."asset_id"
      WHERE n."deleted_at" IS NULL AND a."deleted_at" IS NOT NULL
    `;
    expect(Number(networkGhosts[0]?.count ?? 0)).toBe(0);
  });

  it("enables trigram search support", async () => {
    const rows = await prisma.$queryRaw<Array<{ extname: string }>>`
      SELECT extname FROM pg_extension
    `;
    expect(rows.map((row) => row.extname)).toContain("pg_trgm");
  });
});
