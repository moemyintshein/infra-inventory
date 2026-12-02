-- Prisma's schema diff does not know about the hand-maintained trigram indexes
-- from the initial migration, so they must be restored after each diff that
-- drops them. Keep this list in sync with the initial migration.
CREATE INDEX IF NOT EXISTS "assets_hostname_trgm_idx" ON "assets" USING GIN ("hostname" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "assets_display_name_trgm_idx" ON "assets" USING GIN ("display_name" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "assets_asset_tag_trgm_idx" ON "assets" USING GIN ("asset_tag" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "assets_serial_number_trgm_idx" ON "assets" USING GIN ("serial_number" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "assets_primary_ip_trgm_idx" ON "assets" USING GIN ("primary_ip" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "applications_name_trgm_idx" ON "applications" USING GIN ("name" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "applications_code_trgm_idx" ON "applications" USING GIN ("code" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "storage_systems_name_trgm_idx" ON "storage_systems" USING GIN ("name" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "services_name_trgm_idx" ON "services" USING GIN ("name" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "documents_title_trgm_idx" ON "documents" USING GIN ("title" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "ip_addresses_address_trgm_idx" ON "ip_addresses" USING GIN ("address" gin_trgm_ops);
