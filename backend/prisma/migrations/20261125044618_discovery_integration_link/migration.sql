-- AlterTable
ALTER TABLE "assets" ADD COLUMN     "discovery_integration_id" UUID;

-- CreateIndex
CREATE INDEX "assets_discovery_integration_id_idx" ON "assets"("discovery_integration_id");

-- AddForeignKey
ALTER TABLE "assets" ADD CONSTRAINT "assets_discovery_integration_id_fkey" FOREIGN KEY ("discovery_integration_id") REFERENCES "integrations"("id") ON DELETE SET NULL ON UPDATE CASCADE;
