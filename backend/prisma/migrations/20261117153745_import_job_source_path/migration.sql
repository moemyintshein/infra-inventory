-- DropIndex
DROP INDEX "applications_code_trgm_idx";

-- DropIndex
DROP INDEX "applications_name_trgm_idx";

-- DropIndex
DROP INDEX "assets_asset_tag_trgm_idx";

-- DropIndex
DROP INDEX "assets_display_name_trgm_idx";

-- DropIndex
DROP INDEX "assets_hostname_trgm_idx";

-- DropIndex
DROP INDEX "assets_primary_ip_trgm_idx";

-- DropIndex
DROP INDEX "assets_serial_number_trgm_idx";

-- DropIndex
DROP INDEX "documents_title_trgm_idx";

-- DropIndex
DROP INDEX "ip_addresses_address_trgm_idx";

-- DropIndex
DROP INDEX "services_name_trgm_idx";

-- DropIndex
DROP INDEX "storage_systems_name_trgm_idx";

-- AlterTable
ALTER TABLE "import_jobs" ADD COLUMN     "source_path" VARCHAR(500);
