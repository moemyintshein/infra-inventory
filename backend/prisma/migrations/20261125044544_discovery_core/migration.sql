-- AlterEnum
ALTER TYPE "discovery_action" ADD VALUE 'stale';

-- AlterTable
ALTER TABLE "assets" ADD COLUMN     "stale_at" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "discovery_jobs" ADD COLUMN     "cancel_requested_at" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "field_provenance" (
    "id" UUID NOT NULL,
    "entity_type" VARCHAR(50) NOT NULL,
    "entity_id" UUID NOT NULL,
    "field_name" VARCHAR(100) NOT NULL,
    "source" "asset_source" NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "field_provenance_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "field_provenance_entity_type_entity_id_idx" ON "field_provenance"("entity_type", "entity_id");

-- CreateIndex
CREATE UNIQUE INDEX "field_provenance_entity_type_entity_id_field_name_key" ON "field_provenance"("entity_type", "entity_id", "field_name");

-- CreateIndex
CREATE INDEX "assets_stale_at_idx" ON "assets"("stale_at");
