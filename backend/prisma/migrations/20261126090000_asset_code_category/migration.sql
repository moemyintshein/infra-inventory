-- AlterTable
ALTER TABLE "assets" ADD COLUMN "asset_code" VARCHAR(100);
ALTER TABLE "assets" ADD COLUMN "asset_category" VARCHAR(100);

-- CreateIndex
CREATE INDEX "assets_asset_code_idx" ON "assets"("asset_code");
CREATE INDEX "assets_asset_category_idx" ON "assets"("asset_category");
