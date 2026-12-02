-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "asset_category" ADD VALUE 'kubernetes_cluster';
ALTER TYPE "asset_category" ADD VALUE 'kubernetes_node';
ALTER TYPE "asset_category" ADD VALUE 'kubernetes_workload';

-- AlterEnum
ALTER TYPE "asset_source" ADD VALUE 'kubernetes';

-- AlterEnum
ALTER TYPE "integration_type" ADD VALUE 'kubernetes';

-- CreateTable
CREATE TABLE "kubernetes_clusters" (
    "id" UUID NOT NULL,
    "asset_id" UUID,
    "name" VARCHAR(200) NOT NULL,
    "endpoint" VARCHAR(500) NOT NULL,
    "version" VARCHAR(100),
    "connection_status" "connection_state" NOT NULL DEFAULT 'unknown',
    "node_count" INTEGER NOT NULL DEFAULT 0,
    "namespace_count" INTEGER NOT NULL DEFAULT 0,
    "workload_count" INTEGER NOT NULL DEFAULT 0,
    "pod_count" INTEGER NOT NULL DEFAULT 0,
    "service_count" INTEGER NOT NULL DEFAULT 0,
    "ingress_count" INTEGER NOT NULL DEFAULT 0,
    "pv_count" INTEGER NOT NULL DEFAULT 0,
    "last_sync_at" TIMESTAMP(3),
    "last_tested_at" TIMESTAMP(3),
    "integration_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "kubernetes_clusters_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "kubernetes_namespaces" (
    "id" UUID NOT NULL,
    "cluster_id" UUID NOT NULL,
    "name" VARCHAR(253) NOT NULL,
    "status" VARCHAR(50) NOT NULL DEFAULT 'Active',
    "labels" JSONB,
    "workload_count" INTEGER NOT NULL DEFAULT 0,
    "pod_count" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "kubernetes_namespaces_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "kubernetes_nodes" (
    "id" UUID NOT NULL,
    "cluster_id" UUID NOT NULL,
    "asset_id" UUID,
    "name" VARCHAR(253) NOT NULL,
    "status" VARCHAR(50) NOT NULL DEFAULT 'Unknown',
    "roles" JSONB,
    "version" VARCHAR(100),
    "os_image" VARCHAR(200),
    "container_runtime" VARCHAR(150),
    "internal_ip" VARCHAR(64),
    "external_ip" VARCHAR(64),
    "cpu_capacity_cores" INTEGER,
    "memory_capacity_mb" INTEGER,
    "pod_capacity" INTEGER,
    "pod_count" INTEGER NOT NULL DEFAULT 0,
    "last_sync_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "kubernetes_nodes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "kubernetes_workloads" (
    "id" UUID NOT NULL,
    "cluster_id" UUID NOT NULL,
    "asset_id" UUID,
    "kind" VARCHAR(50) NOT NULL,
    "namespace" VARCHAR(253) NOT NULL,
    "name" VARCHAR(253) NOT NULL,
    "status" VARCHAR(50) NOT NULL DEFAULT 'unknown',
    "replicas_desired" INTEGER,
    "replicas_ready" INTEGER,
    "replicas_available" INTEGER,
    "images" JSONB,
    "labels" JSONB,
    "last_sync_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "kubernetes_workloads_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "kubernetes_pods" (
    "id" UUID NOT NULL,
    "cluster_id" UUID NOT NULL,
    "node_id" UUID,
    "workload_id" UUID,
    "namespace" VARCHAR(253) NOT NULL,
    "name" VARCHAR(253) NOT NULL,
    "phase" VARCHAR(50) NOT NULL DEFAULT 'Unknown',
    "qos_class" VARCHAR(50),
    "pod_ip" VARCHAR(64),
    "host_ip" VARCHAR(64),
    "restart_count" INTEGER NOT NULL DEFAULT 0,
    "container_count" INTEGER NOT NULL DEFAULT 0,
    "images" JSONB,
    "cpu_request_millicores" INTEGER,
    "memory_request_mb" INTEGER,
    "cpu_limit_millicores" INTEGER,
    "memory_limit_mb" INTEGER,
    "started_at" TIMESTAMP(3),
    "last_sync_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "kubernetes_pods_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "kubernetes_services" (
    "id" UUID NOT NULL,
    "cluster_id" UUID NOT NULL,
    "namespace" VARCHAR(253) NOT NULL,
    "name" VARCHAR(253) NOT NULL,
    "type" VARCHAR(50) NOT NULL DEFAULT 'ClusterIP',
    "cluster_ip" VARCHAR(64),
    "external_ips" JSONB,
    "selector" JSONB,
    "ports" JSONB,
    "last_sync_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "kubernetes_services_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "kubernetes_ingresses" (
    "id" UUID NOT NULL,
    "cluster_id" UUID NOT NULL,
    "namespace" VARCHAR(253) NOT NULL,
    "name" VARCHAR(253) NOT NULL,
    "class_name" VARCHAR(150),
    "hosts" JSONB,
    "tls" JSONB,
    "last_sync_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "kubernetes_ingresses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "kubernetes_persistent_volumes" (
    "id" UUID NOT NULL,
    "cluster_id" UUID NOT NULL,
    "name" VARCHAR(253) NOT NULL,
    "capacity_bytes" BIGINT NOT NULL DEFAULT 0,
    "access_modes" JSONB,
    "reclaim_policy" VARCHAR(50),
    "status" VARCHAR(50) NOT NULL DEFAULT 'Available',
    "storage_class" VARCHAR(150),
    "claim_namespace" VARCHAR(253),
    "claim_name" VARCHAR(253),
    "last_sync_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "kubernetes_persistent_volumes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "kubernetes_persistent_volume_claims" (
    "id" UUID NOT NULL,
    "cluster_id" UUID NOT NULL,
    "namespace" VARCHAR(253) NOT NULL,
    "name" VARCHAR(253) NOT NULL,
    "status" VARCHAR(50) NOT NULL DEFAULT 'Pending',
    "volume_name" VARCHAR(253),
    "capacity_bytes" BIGINT NOT NULL DEFAULT 0,
    "access_modes" JSONB,
    "storage_class" VARCHAR(150),
    "last_sync_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "kubernetes_persistent_volume_claims_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "kubernetes_clusters_asset_id_key" ON "kubernetes_clusters"("asset_id");

-- CreateIndex
CREATE UNIQUE INDEX "kubernetes_clusters_integration_id_key" ON "kubernetes_clusters"("integration_id");

-- CreateIndex
CREATE INDEX "kubernetes_clusters_integration_id_idx" ON "kubernetes_clusters"("integration_id");

-- CreateIndex
CREATE INDEX "kubernetes_namespaces_cluster_id_idx" ON "kubernetes_namespaces"("cluster_id");

-- CreateIndex
CREATE UNIQUE INDEX "kubernetes_namespaces_cluster_id_name_key" ON "kubernetes_namespaces"("cluster_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "kubernetes_nodes_asset_id_key" ON "kubernetes_nodes"("asset_id");

-- CreateIndex
CREATE INDEX "kubernetes_nodes_cluster_id_idx" ON "kubernetes_nodes"("cluster_id");

-- CreateIndex
CREATE INDEX "kubernetes_nodes_asset_id_idx" ON "kubernetes_nodes"("asset_id");

-- CreateIndex
CREATE UNIQUE INDEX "kubernetes_nodes_cluster_id_name_key" ON "kubernetes_nodes"("cluster_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "kubernetes_workloads_asset_id_key" ON "kubernetes_workloads"("asset_id");

-- CreateIndex
CREATE INDEX "kubernetes_workloads_cluster_id_idx" ON "kubernetes_workloads"("cluster_id");

-- CreateIndex
CREATE INDEX "kubernetes_workloads_namespace_idx" ON "kubernetes_workloads"("namespace");

-- CreateIndex
CREATE INDEX "kubernetes_workloads_asset_id_idx" ON "kubernetes_workloads"("asset_id");

-- CreateIndex
CREATE UNIQUE INDEX "kubernetes_workloads_cluster_id_kind_namespace_name_key" ON "kubernetes_workloads"("cluster_id", "kind", "namespace", "name");

-- CreateIndex
CREATE INDEX "kubernetes_pods_cluster_id_idx" ON "kubernetes_pods"("cluster_id");

-- CreateIndex
CREATE INDEX "kubernetes_pods_namespace_idx" ON "kubernetes_pods"("namespace");

-- CreateIndex
CREATE INDEX "kubernetes_pods_node_id_idx" ON "kubernetes_pods"("node_id");

-- CreateIndex
CREATE INDEX "kubernetes_pods_workload_id_idx" ON "kubernetes_pods"("workload_id");

-- CreateIndex
CREATE UNIQUE INDEX "kubernetes_pods_cluster_id_namespace_name_key" ON "kubernetes_pods"("cluster_id", "namespace", "name");

-- CreateIndex
CREATE INDEX "kubernetes_services_cluster_id_idx" ON "kubernetes_services"("cluster_id");

-- CreateIndex
CREATE INDEX "kubernetes_services_namespace_idx" ON "kubernetes_services"("namespace");

-- CreateIndex
CREATE UNIQUE INDEX "kubernetes_services_cluster_id_namespace_name_key" ON "kubernetes_services"("cluster_id", "namespace", "name");

-- CreateIndex
CREATE INDEX "kubernetes_ingresses_cluster_id_idx" ON "kubernetes_ingresses"("cluster_id");

-- CreateIndex
CREATE INDEX "kubernetes_ingresses_namespace_idx" ON "kubernetes_ingresses"("namespace");

-- CreateIndex
CREATE UNIQUE INDEX "kubernetes_ingresses_cluster_id_namespace_name_key" ON "kubernetes_ingresses"("cluster_id", "namespace", "name");

-- CreateIndex
CREATE INDEX "kubernetes_persistent_volumes_cluster_id_idx" ON "kubernetes_persistent_volumes"("cluster_id");

-- CreateIndex
CREATE UNIQUE INDEX "kubernetes_persistent_volumes_cluster_id_name_key" ON "kubernetes_persistent_volumes"("cluster_id", "name");

-- CreateIndex
CREATE INDEX "kubernetes_persistent_volume_claims_cluster_id_idx" ON "kubernetes_persistent_volume_claims"("cluster_id");

-- CreateIndex
CREATE INDEX "kubernetes_persistent_volume_claims_namespace_idx" ON "kubernetes_persistent_volume_claims"("namespace");

-- CreateIndex
CREATE UNIQUE INDEX "kubernetes_persistent_volume_claims_cluster_id_namespace_na_key" ON "kubernetes_persistent_volume_claims"("cluster_id", "namespace", "name");

-- AddForeignKey
ALTER TABLE "kubernetes_clusters" ADD CONSTRAINT "kubernetes_clusters_integration_id_fkey" FOREIGN KEY ("integration_id") REFERENCES "integrations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "kubernetes_clusters" ADD CONSTRAINT "kubernetes_clusters_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "assets"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "kubernetes_namespaces" ADD CONSTRAINT "kubernetes_namespaces_cluster_id_fkey" FOREIGN KEY ("cluster_id") REFERENCES "kubernetes_clusters"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "kubernetes_nodes" ADD CONSTRAINT "kubernetes_nodes_cluster_id_fkey" FOREIGN KEY ("cluster_id") REFERENCES "kubernetes_clusters"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "kubernetes_nodes" ADD CONSTRAINT "kubernetes_nodes_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "assets"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "kubernetes_workloads" ADD CONSTRAINT "kubernetes_workloads_cluster_id_fkey" FOREIGN KEY ("cluster_id") REFERENCES "kubernetes_clusters"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "kubernetes_workloads" ADD CONSTRAINT "kubernetes_workloads_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "assets"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "kubernetes_pods" ADD CONSTRAINT "kubernetes_pods_cluster_id_fkey" FOREIGN KEY ("cluster_id") REFERENCES "kubernetes_clusters"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "kubernetes_pods" ADD CONSTRAINT "kubernetes_pods_node_id_fkey" FOREIGN KEY ("node_id") REFERENCES "kubernetes_nodes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "kubernetes_pods" ADD CONSTRAINT "kubernetes_pods_workload_id_fkey" FOREIGN KEY ("workload_id") REFERENCES "kubernetes_workloads"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "kubernetes_services" ADD CONSTRAINT "kubernetes_services_cluster_id_fkey" FOREIGN KEY ("cluster_id") REFERENCES "kubernetes_clusters"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "kubernetes_ingresses" ADD CONSTRAINT "kubernetes_ingresses_cluster_id_fkey" FOREIGN KEY ("cluster_id") REFERENCES "kubernetes_clusters"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "kubernetes_persistent_volumes" ADD CONSTRAINT "kubernetes_persistent_volumes_cluster_id_fkey" FOREIGN KEY ("cluster_id") REFERENCES "kubernetes_clusters"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "kubernetes_persistent_volume_claims" ADD CONSTRAINT "kubernetes_persistent_volume_claims_cluster_id_fkey" FOREIGN KEY ("cluster_id") REFERENCES "kubernetes_clusters"("id") ON DELETE CASCADE ON UPDATE CASCADE;
