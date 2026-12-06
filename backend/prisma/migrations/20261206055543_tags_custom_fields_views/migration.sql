-- CreateEnum
CREATE TYPE "TagEntityType" AS ENUM ('asset', 'application', 'document', 'service');

-- CreateEnum
CREATE TYPE "CustomFieldType" AS ENUM ('text', 'textarea', 'number', 'date', 'boolean', 'select', 'multi_select', 'url', 'email');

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

-- CreateTable
CREATE TABLE "tags" (
    "id" UUID NOT NULL,
    "name" VARCHAR(60) NOT NULL,
    "slug" VARCHAR(80) NOT NULL,
    "color" VARCHAR(20),
    "description" VARCHAR(250),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "tags_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tag_assignments" (
    "id" UUID NOT NULL,
    "tag_id" UUID NOT NULL,
    "entity_type" "TagEntityType" NOT NULL,
    "entity_id" UUID NOT NULL,
    "assigned_by_id" UUID,
    "assigned_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tag_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "custom_field_definitions" (
    "id" UUID NOT NULL,
    "key" VARCHAR(50) NOT NULL,
    "label" VARCHAR(100) NOT NULL,
    "description" VARCHAR(500),
    "field_type" "CustomFieldType" NOT NULL,
    "asset_type_id" UUID,
    "options" JSONB,
    "is_required" BOOLEAN NOT NULL DEFAULT false,
    "is_searchable" BOOLEAN NOT NULL DEFAULT true,
    "show_in_list" BOOLEAN NOT NULL DEFAULT false,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "custom_field_definitions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "custom_field_values" (
    "id" UUID NOT NULL,
    "definition_id" UUID NOT NULL,
    "asset_id" UUID NOT NULL,
    "value_text" VARCHAR(2000),
    "value_number" DOUBLE PRECISION,
    "value_date" DATE,
    "value_boolean" BOOLEAN,
    "value_array" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "custom_field_values_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "saved_views" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "scope" VARCHAR(40) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "filters" JSONB NOT NULL,
    "sort" VARCHAR(100),
    "columns" JSONB,
    "is_shared" BOOLEAN NOT NULL DEFAULT false,
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "saved_views_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "asset_attachments" (
    "id" UUID NOT NULL,
    "asset_id" UUID NOT NULL,
    "filename" VARCHAR(255) NOT NULL,
    "mime_type" VARCHAR(150) NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "storage_path" VARCHAR(500) NOT NULL,
    "uploaded_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "asset_attachments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "tags_name_key" ON "tags"("name");

-- CreateIndex
CREATE UNIQUE INDEX "tags_slug_key" ON "tags"("slug");

-- CreateIndex
CREATE INDEX "tag_assignments_entity_type_entity_id_idx" ON "tag_assignments"("entity_type", "entity_id");

-- CreateIndex
CREATE INDEX "tag_assignments_tag_id_idx" ON "tag_assignments"("tag_id");

-- CreateIndex
CREATE UNIQUE INDEX "tag_assignments_tag_id_entity_type_entity_id_key" ON "tag_assignments"("tag_id", "entity_type", "entity_id");

-- CreateIndex
CREATE UNIQUE INDEX "custom_field_definitions_key_key" ON "custom_field_definitions"("key");

-- CreateIndex
CREATE INDEX "custom_field_definitions_asset_type_id_sort_order_idx" ON "custom_field_definitions"("asset_type_id", "sort_order");

-- CreateIndex
CREATE INDEX "custom_field_values_definition_id_value_text_idx" ON "custom_field_values"("definition_id", "value_text");

-- CreateIndex
CREATE INDEX "custom_field_values_definition_id_value_number_idx" ON "custom_field_values"("definition_id", "value_number");

-- CreateIndex
CREATE INDEX "custom_field_values_definition_id_value_date_idx" ON "custom_field_values"("definition_id", "value_date");

-- CreateIndex
CREATE INDEX "custom_field_values_definition_id_value_boolean_idx" ON "custom_field_values"("definition_id", "value_boolean");

-- CreateIndex
CREATE UNIQUE INDEX "custom_field_values_definition_id_asset_id_key" ON "custom_field_values"("definition_id", "asset_id");

-- CreateIndex
CREATE INDEX "saved_views_scope_is_shared_idx" ON "saved_views"("scope", "is_shared");

-- CreateIndex
CREATE UNIQUE INDEX "saved_views_user_id_scope_name_key" ON "saved_views"("user_id", "scope", "name");

-- CreateIndex
CREATE INDEX "asset_attachments_asset_id_idx" ON "asset_attachments"("asset_id");

-- AddForeignKey
ALTER TABLE "tag_assignments" ADD CONSTRAINT "tag_assignments_tag_id_fkey" FOREIGN KEY ("tag_id") REFERENCES "tags"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tag_assignments" ADD CONSTRAINT "tag_assignments_assigned_by_id_fkey" FOREIGN KEY ("assigned_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "custom_field_definitions" ADD CONSTRAINT "custom_field_definitions_asset_type_id_fkey" FOREIGN KEY ("asset_type_id") REFERENCES "asset_types"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "custom_field_values" ADD CONSTRAINT "custom_field_values_definition_id_fkey" FOREIGN KEY ("definition_id") REFERENCES "custom_field_definitions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "custom_field_values" ADD CONSTRAINT "custom_field_values_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "assets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "saved_views" ADD CONSTRAINT "saved_views_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asset_attachments" ADD CONSTRAINT "asset_attachments_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "assets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asset_attachments" ADD CONSTRAINT "asset_attachments_uploaded_by_id_fkey" FOREIGN KEY ("uploaded_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Prisma's schema diff drops the hand-maintained trigram indexes; restore them
-- here. Keep this list in sync with 20261117154000_restore_search_indexes.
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

-- Fast containment checks for multi-select custom field filters.
CREATE INDEX IF NOT EXISTS "custom_field_values_value_array_gin_idx" ON "custom_field_values" USING GIN ("value_array");
