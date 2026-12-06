-- DropIndex

-- DropIndex

-- DropIndex

-- DropIndex

-- DropIndex

-- DropIndex

-- DropIndex

-- DropIndex

-- DropIndex

-- DropIndex

-- DropIndex

-- DropIndex

-- AlterTable
ALTER TABLE "assets" ADD COLUMN     "cost_center" VARCHAR(100),
ADD COLUMN     "currency" VARCHAR(3),
ADD COLUMN     "end_of_life" DATE,
ADD COLUMN     "license_expiry" DATE,
ADD COLUMN     "license_type" VARCHAR(100),
ADD COLUMN     "purchase_date" DATE,
ADD COLUMN     "purchase_order" VARCHAR(100),
ADD COLUMN     "purchase_price" DECIMAL(14,2),
ADD COLUMN     "support_contract" VARCHAR(200),
ADD COLUMN     "support_expiry" DATE,
ADD COLUMN     "vendor" VARCHAR(150),
ADD COLUMN     "warranty_end" DATE,
ADD COLUMN     "warranty_start" DATE;

-- Prisma's schema diff drops the hand-maintained trigram and GIN indexes;
-- restore them here. Keep this list in sync with the previous migration.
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
CREATE INDEX IF NOT EXISTS "custom_field_values_value_array_gin_idx" ON "custom_field_values" USING GIN ("value_array");
