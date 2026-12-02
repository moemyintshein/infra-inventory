-- AlterEnum
ALTER TYPE "asset_category" ADD VALUE 'vcenter';
ALTER TYPE "asset_category" ADD VALUE 'datacenter';
ALTER TYPE "asset_category" ADD VALUE 'cluster';
ALTER TYPE "asset_category" ADD VALUE 'datastore';
ALTER TYPE "asset_category" ADD VALUE 'storage_pool';
ALTER TYPE "asset_category" ADD VALUE 'storage_volume';

-- AlterTable
ALTER TABLE "virtualization_managers" ADD COLUMN "asset_id" UUID;
ALTER TABLE "datacenters" ADD COLUMN "asset_id" UUID;
ALTER TABLE "clusters" ADD COLUMN "asset_id" UUID;
ALTER TABLE "storage_pools" ADD COLUMN "asset_id" UUID;
ALTER TABLE "storage_volumes" ADD COLUMN "asset_id" UUID;

-- CreateIndex
CREATE UNIQUE INDEX "virtualization_managers_asset_id_key" ON "virtualization_managers"("asset_id");
CREATE UNIQUE INDEX "datacenters_asset_id_key" ON "datacenters"("asset_id");
CREATE UNIQUE INDEX "clusters_asset_id_key" ON "clusters"("asset_id");
CREATE UNIQUE INDEX "storage_pools_asset_id_key" ON "storage_pools"("asset_id");
CREATE UNIQUE INDEX "storage_volumes_asset_id_key" ON "storage_volumes"("asset_id");

-- AddForeignKey
ALTER TABLE "virtualization_managers" ADD CONSTRAINT "virtualization_managers_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "assets"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "datacenters" ADD CONSTRAINT "datacenters_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "assets"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "clusters" ADD CONSTRAINT "clusters_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "assets"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "storage_pools" ADD CONSTRAINT "storage_pools_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "assets"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "storage_volumes" ADD CONSTRAINT "storage_volumes_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "assets"("id") ON DELETE SET NULL ON UPDATE CASCADE;
