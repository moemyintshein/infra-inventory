-- CreateEnum
CREATE TYPE "asset_category" AS ENUM ('physical_server', 'virtual_machine', 'hypervisor', 'storage_system', 'network_switch', 'firewall', 'load_balancer', 'router', 'backup_appliance', 'other');

-- CreateEnum
CREATE TYPE "asset_status" AS ENUM ('active', 'inactive', 'maintenance', 'provisioning', 'retired', 'archived', 'unknown');

-- CreateEnum
CREATE TYPE "asset_source" AS ENUM ('manual', 'ansible', 'vmware', 'storage_api', 'network_api', 'import', 'other');

-- CreateEnum
CREATE TYPE "health_status" AS ENUM ('unknown', 'healthy', 'warning', 'critical');

-- CreateEnum
CREATE TYPE "criticality" AS ENUM ('low', 'medium', 'high', 'critical');

-- CreateEnum
CREATE TYPE "application_status" AS ENUM ('active', 'inactive', 'maintenance', 'retired', 'decommissioned');

-- CreateEnum
CREATE TYPE "relationship_type" AS ENUM ('runs_on', 'hosted_by', 'depends_on', 'connected_to', 'uses_storage_from', 'communicates_with', 'owned_by', 'managed_by', 'backup_of');

-- CreateEnum
CREATE TYPE "job_status" AS ENUM ('pending', 'running', 'completed', 'partially_completed', 'failed', 'cancelled');

-- CreateEnum
CREATE TYPE "job_mode" AS ENUM ('full', 'incremental', 'dry_run');

-- CreateEnum
CREATE TYPE "discovery_action" AS ENUM ('created', 'updated', 'skipped', 'unchanged', 'error');

-- CreateEnum
CREATE TYPE "integration_type" AS ENUM ('ansible', 'vmware', 'storage_powerstore', 'storage_unity', 'storage_powerprotect', 'network', 'device_import');

-- CreateEnum
CREATE TYPE "storage_adapter" AS ENUM ('powerstore', 'unity', 'powerprotect', 'generic_san', 'nas', 'other');

-- CreateEnum
CREATE TYPE "connection_state" AS ENUM ('connected', 'disconnected', 'not_responding', 'unknown');

-- CreateEnum
CREATE TYPE "power_state" AS ENUM ('powered_on', 'powered_off', 'suspended', 'unknown');

-- CreateEnum
CREATE TYPE "device_role" AS ENUM ('switch', 'router', 'firewall', 'load_balancer', 'other');

-- CreateEnum
CREATE TYPE "interface_type" AS ENUM ('ethernet', 'fibre_channel', 'vlan', 'loopback', 'bond', 'bridge', 'virtual', 'other');

-- CreateEnum
CREATE TYPE "interface_status" AS ENUM ('up', 'down', 'disabled', 'unknown');

-- CreateEnum
CREATE TYPE "ip_assignment_status" AS ENUM ('available', 'reserved', 'assigned', 'dhcp', 'unknown');

-- CreateEnum
CREATE TYPE "service_startup_type" AS ENUM ('automatic', 'automatic_delayed', 'manual', 'disabled', 'unknown');

-- CreateEnum
CREATE TYPE "running_status" AS ENUM ('running', 'stopped', 'failed', 'unknown');

-- CreateEnum
CREATE TYPE "port_protocol" AS ENUM ('tcp', 'udp');

-- CreateEnum
CREATE TYPE "listening_status" AS ENUM ('listening', 'not_listening', 'unknown');

-- CreateEnum
CREATE TYPE "maintenance_type" AS ENUM ('preventive', 'corrective', 'emergency', 'inspection', 'upgrade', 'other');

-- CreateEnum
CREATE TYPE "maintenance_result" AS ENUM ('success', 'partial', 'failed', 'pending');

-- CreateEnum
CREATE TYPE "document_category" AS ENUM ('server_configuration', 'application_configuration', 'storage_configuration', 'network_configuration', 'troubleshooting', 'sop', 'backup_procedure', 'recovery_procedure', 'maintenance_procedure', 'other');

-- CreateEnum
CREATE TYPE "notification_level" AS ENUM ('info', 'success', 'warning', 'error');

-- CreateEnum
CREATE TYPE "import_type" AS ENUM ('server', 'storage', 'network', 'application', 'ip');

-- CreateEnum
CREATE TYPE "import_status" AS ENUM ('pending', 'validated', 'completed', 'failed');

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "email" VARCHAR(255) NOT NULL,
    "password_hash" TEXT NOT NULL,
    "first_name" VARCHAR(100) NOT NULL,
    "last_name" VARCHAR(100) NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "must_change_password" BOOLEAN NOT NULL DEFAULT false,
    "token_version" INTEGER NOT NULL DEFAULT 0,
    "last_login_at" TIMESTAMP(3),
    "failed_login_count" INTEGER NOT NULL DEFAULT 0,
    "locked_until" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "roles" (
    "id" UUID NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "slug" VARCHAR(100) NOT NULL,
    "description" VARCHAR(500),
    "is_system" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "roles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "permissions" (
    "id" UUID NOT NULL,
    "key" VARCHAR(100) NOT NULL,
    "module" VARCHAR(50) NOT NULL,
    "action" VARCHAR(50) NOT NULL,
    "description" VARCHAR(255),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "permissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "role_permissions" (
    "id" UUID NOT NULL,
    "role_id" UUID NOT NULL,
    "permission_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "role_permissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_roles" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "role_id" UUID NOT NULL,
    "assigned_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_roles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "refresh_tokens" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "token_hash" VARCHAR(128) NOT NULL,
    "family_id" UUID NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "revoked_at" TIMESTAMP(3),
    "replaced_by_id" UUID,
    "created_by_ip" VARCHAR(64),
    "user_agent" VARCHAR(500),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "refresh_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "login_attempts" (
    "id" UUID NOT NULL,
    "email" VARCHAR(255) NOT NULL,
    "ip_address" VARCHAR(64),
    "user_agent" VARCHAR(500),
    "success" BOOLEAN NOT NULL,
    "failure_reason" VARCHAR(100),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "login_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "system_settings" (
    "id" UUID NOT NULL,
    "key" VARCHAR(100) NOT NULL,
    "value" JSONB NOT NULL,
    "description" VARCHAR(500),
    "updated_by_id" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "system_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "asset_types" (
    "id" UUID NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "slug" VARCHAR(100) NOT NULL,
    "category" "asset_category" NOT NULL,
    "description" VARCHAR(500),
    "icon" VARCHAR(50),
    "is_system" BOOLEAN NOT NULL DEFAULT false,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "asset_types_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "environments" (
    "id" UUID NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "slug" VARCHAR(100) NOT NULL,
    "description" VARCHAR(500),
    "color" VARCHAR(20) NOT NULL DEFAULT '#64748b',
    "is_system" BOOLEAN NOT NULL DEFAULT false,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "environments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "locations" (
    "id" UUID NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "code" VARCHAR(50) NOT NULL,
    "site_type" VARCHAR(50),
    "address" VARCHAR(255),
    "city" VARCHAR(100),
    "country" VARCHAR(100),
    "notes" VARCHAR(1000),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "locations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "racks" (
    "id" UUID NOT NULL,
    "location_id" UUID NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "row" VARCHAR(50),
    "position" VARCHAR(50),
    "total_units" INTEGER,
    "description" VARCHAR(500),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "racks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "operating_systems" (
    "id" UUID NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "version" VARCHAR(100) NOT NULL,
    "family" VARCHAR(50) NOT NULL DEFAULT 'linux',
    "vendor" VARCHAR(100),
    "eol_date" TIMESTAMP(3),
    "is_system" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "operating_systems_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assets" (
    "id" UUID NOT NULL,
    "asset_tag" VARCHAR(100),
    "hostname" VARCHAR(253) NOT NULL,
    "display_name" VARCHAR(200),
    "asset_type_id" UUID NOT NULL,
    "manufacturer" VARCHAR(150),
    "model" VARCHAR(150),
    "serial_number" VARCHAR(150),
    "management_ip" VARCHAR(64),
    "primary_ip" VARCHAR(64),
    "operating_system_id" UUID,
    "os_version" VARCHAR(150),
    "cpu_model" VARCHAR(200),
    "cpu_cores" INTEGER,
    "memory_mb" INTEGER,
    "disk_bytes" BIGINT,
    "environment_id" UUID,
    "location_id" UUID,
    "datacenter" VARCHAR(150),
    "rack_id" UUID,
    "rack_unit" VARCHAR(50),
    "owner_name" VARCHAR(150),
    "owner_email" VARCHAR(255),
    "owner_phone" VARCHAR(50),
    "business_application" VARCHAR(200),
    "description" VARCHAR(4000),
    "status" "asset_status" NOT NULL DEFAULT 'active',
    "source" "asset_source" NOT NULL DEFAULT 'manual',
    "source_ref" VARCHAR(255),
    "last_discovered_at" TIMESTAMP(3),
    "archived_at" TIMESTAMP(3),
    "created_by_id" UUID,
    "updated_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "assets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "server_details" (
    "id" UUID NOT NULL,
    "asset_id" UUID NOT NULL,
    "form_factor" VARCHAR(100),
    "cpu_sockets" INTEGER,
    "cpu_cores" INTEGER,
    "cpu_threads" INTEGER,
    "memory_mb" INTEGER,
    "disk_bytes" BIGINT,
    "raid_controller" VARCHAR(200),
    "bios_version" VARCHAR(100),
    "ilo_type" VARCHAR(50),
    "ilo_ip" VARCHAR(64),
    "power_state" VARCHAR(50),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "server_details_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "virtualization_managers" (
    "id" UUID NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "endpoint" VARCHAR(500) NOT NULL,
    "version" VARCHAR(100),
    "management_ip" VARCHAR(64),
    "connection_status" "connection_state" NOT NULL DEFAULT 'unknown',
    "last_sync_at" TIMESTAMP(3),
    "last_tested_at" TIMESTAMP(3),
    "integration_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "virtualization_managers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "datacenters" (
    "id" UUID NOT NULL,
    "manager_id" UUID NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "mo_ref_id" VARCHAR(100),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "datacenters_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "clusters" (
    "id" UUID NOT NULL,
    "datacenter_id" UUID NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "mo_ref_id" VARCHAR(100),
    "ha_enabled" BOOLEAN NOT NULL DEFAULT false,
    "drs_enabled" BOOLEAN NOT NULL DEFAULT false,
    "cpu_cores" INTEGER,
    "memory_mb" INTEGER,
    "host_count" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "clusters_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hypervisors" (
    "id" UUID NOT NULL,
    "asset_id" UUID NOT NULL,
    "manager_id" UUID,
    "cluster_id" UUID,
    "version" VARCHAR(100),
    "build_number" VARCHAR(50),
    "connection_state" "connection_state" NOT NULL DEFAULT 'unknown',
    "cpu_model" VARCHAR(200),
    "cpu_cores" INTEGER,
    "memory_mb" INTEGER,
    "vm_count" INTEGER NOT NULL DEFAULT 0,
    "mo_ref_id" VARCHAR(100),
    "last_sync_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "hypervisors_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "virtual_machines" (
    "id" UUID NOT NULL,
    "asset_id" UUID NOT NULL,
    "hypervisor_id" UUID,
    "cluster_id" UUID,
    "manager_id" UUID,
    "guest_os" VARCHAR(200),
    "guest_os_version" VARCHAR(100),
    "power_state" "power_state" NOT NULL DEFAULT 'unknown',
    "vcpu" INTEGER,
    "memory_mb" INTEGER,
    "provisioned_disk_bytes" BIGINT,
    "used_disk_bytes" BIGINT,
    "bios_uuid" VARCHAR(100),
    "instance_uuid" VARCHAR(100),
    "mo_ref_id" VARCHAR(100),
    "tools_status" VARCHAR(50),
    "last_sync_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "virtual_machines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "datastores" (
    "id" UUID NOT NULL,
    "asset_id" UUID,
    "manager_id" UUID,
    "cluster_id" UUID,
    "name" VARCHAR(200) NOT NULL,
    "type" VARCHAR(50),
    "access_type" VARCHAR(50),
    "capacity_bytes" BIGINT NOT NULL DEFAULT 0,
    "used_bytes" BIGINT NOT NULL DEFAULT 0,
    "free_bytes" BIGINT NOT NULL DEFAULT 0,
    "usage_percent" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "mo_ref_id" VARCHAR(100),
    "last_sync_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "datastores_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "vm_datastores" (
    "id" UUID NOT NULL,
    "virtual_machine_id" UUID NOT NULL,
    "datastore_id" UUID NOT NULL,
    "path" VARCHAR(500),

    CONSTRAINT "vm_datastores_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "storage_systems" (
    "id" UUID NOT NULL,
    "asset_id" UUID,
    "name" VARCHAR(200) NOT NULL,
    "vendor" VARCHAR(100) NOT NULL,
    "model" VARCHAR(150),
    "serial_number" VARCHAR(150),
    "management_ip" VARCHAR(64),
    "firmware_version" VARCHAR(100),
    "environment_id" UUID,
    "location_id" UUID,
    "total_bytes" BIGINT NOT NULL DEFAULT 0,
    "used_bytes" BIGINT NOT NULL DEFAULT 0,
    "free_bytes" BIGINT NOT NULL DEFAULT 0,
    "usage_percent" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "physical_total_bytes" BIGINT,
    "physical_used_bytes" BIGINT,
    "health_status" "health_status" NOT NULL DEFAULT 'unknown',
    "adapter" "storage_adapter" NOT NULL DEFAULT 'other',
    "integration_id" UUID,
    "last_sync_at" TIMESTAMP(3),
    "description" VARCHAR(2000),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "storage_systems_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "storage_pools" (
    "id" UUID NOT NULL,
    "storage_system_id" UUID NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "external_id" VARCHAR(200),
    "pool_type" VARCHAR(100),
    "total_bytes" BIGINT NOT NULL DEFAULT 0,
    "used_bytes" BIGINT NOT NULL DEFAULT 0,
    "free_bytes" BIGINT NOT NULL DEFAULT 0,
    "usage_percent" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "health_status" "health_status" NOT NULL DEFAULT 'unknown',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "storage_pools_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "storage_volumes" (
    "id" UUID NOT NULL,
    "storage_system_id" UUID NOT NULL,
    "storage_pool_id" UUID,
    "name" VARCHAR(200) NOT NULL,
    "volume_id" VARCHAR(200),
    "external_id" VARCHAR(200),
    "capacity_bytes" BIGINT NOT NULL DEFAULT 0,
    "used_bytes" BIGINT NOT NULL DEFAULT 0,
    "lun_id" VARCHAR(50),
    "provisioning_type" VARCHAR(50),
    "host_mapping_status" VARCHAR(50),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "storage_volumes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "storage_host_mappings" (
    "id" UUID NOT NULL,
    "volume_id" UUID NOT NULL,
    "host_name" VARCHAR(200) NOT NULL,
    "host_id" VARCHAR(100),
    "protocol" VARCHAR(50),
    "lun_id" VARCHAR(50),
    "mapped_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "storage_host_mappings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "network_devices" (
    "id" UUID NOT NULL,
    "asset_id" UUID,
    "hostname" VARCHAR(253),
    "management_ip" VARCHAR(64),
    "vendor" VARCHAR(100),
    "model" VARCHAR(150),
    "serial_number" VARCHAR(150),
    "firmware" VARCHAR(100),
    "device_role" "device_role" NOT NULL DEFAULT 'switch',
    "port_count" INTEGER,
    "os_version" VARCHAR(100),
    "environment_id" UUID,
    "location_id" UUID,
    "description" VARCHAR(2000),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "network_devices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "vlans" (
    "id" UUID NOT NULL,
    "vlan_id" INTEGER NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "description" VARCHAR(500),
    "environment_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "vlans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subnets" (
    "id" UUID NOT NULL,
    "cidr" VARCHAR(64) NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "gateway" VARCHAR(64),
    "vlan_id" UUID,
    "environment_id" UUID,
    "description" VARCHAR(500),
    "network_address" VARCHAR(64),
    "broadcast" VARCHAR(64),
    "prefix_length" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "subnets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "network_interfaces" (
    "id" UUID NOT NULL,
    "asset_id" UUID NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "type" "interface_type" NOT NULL DEFAULT 'ethernet',
    "mac_address" VARCHAR(32),
    "ip_address" VARCHAR(64),
    "vlan_id" UUID,
    "speed_mbps" INTEGER,
    "status" "interface_status" NOT NULL DEFAULT 'unknown',
    "is_physical" BOOLEAN NOT NULL DEFAULT true,
    "description" VARCHAR(500),
    "discovered_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "network_interfaces_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ip_addresses" (
    "id" UUID NOT NULL,
    "address" VARCHAR(64) NOT NULL,
    "subnet_id" UUID,
    "gateway" VARCHAR(64),
    "vlan_id" UUID,
    "environment_id" UUID,
    "asset_id" UUID,
    "interface_id" UUID,
    "assignment_status" "ip_assignment_status" NOT NULL DEFAULT 'unknown',
    "hostname" VARCHAR(253),
    "dns_name" VARCHAR(253),
    "notes" VARCHAR(500),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ip_addresses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "applications" (
    "id" UUID NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "code" VARCHAR(50) NOT NULL,
    "description" VARCHAR(4000),
    "category" VARCHAR(100),
    "environment_id" UUID,
    "business_owner" VARCHAR(150),
    "technical_owner" VARCHAR(150),
    "owner_email" VARCHAR(255),
    "owner_phone" VARCHAR(50),
    "criticality" "criticality" NOT NULL DEFAULT 'medium',
    "production_url" VARCHAR(500),
    "uat_url" VARCHAR(500),
    "sit_url" VARCHAR(500),
    "status" "application_status" NOT NULL DEFAULT 'active',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "applications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "application_servers" (
    "id" UUID NOT NULL,
    "application_id" UUID NOT NULL,
    "asset_id" UUID NOT NULL,
    "role" VARCHAR(50) NOT NULL DEFAULT 'primary',
    "environment_id" UUID,
    "notes" VARCHAR(500),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "application_servers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "application_urls" (
    "id" UUID NOT NULL,
    "application_id" UUID NOT NULL,
    "url" VARCHAR(500) NOT NULL,
    "label" VARCHAR(100),
    "type" VARCHAR(30) NOT NULL DEFAULT 'other',
    "is_primary" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "application_urls_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "application_dependencies" (
    "id" UUID NOT NULL,
    "application_id" UUID NOT NULL,
    "depends_on_application_id" UUID NOT NULL,
    "dependency_type" VARCHAR(50) NOT NULL DEFAULT 'depends_on',
    "criticality" "criticality" NOT NULL DEFAULT 'medium',
    "verified" BOOLEAN NOT NULL DEFAULT false,
    "notes" VARCHAR(500),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "application_dependencies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "services" (
    "id" UUID NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "display_name" VARCHAR(200),
    "service_type" VARCHAR(100),
    "vendor" VARCHAR(100),
    "version" VARCHAR(100),
    "description" VARCHAR(1000),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "services_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "asset_services" (
    "id" UUID NOT NULL,
    "asset_id" UUID NOT NULL,
    "service_id" UUID NOT NULL,
    "startup_type" "service_startup_type" NOT NULL DEFAULT 'unknown',
    "running_status" "running_status" NOT NULL DEFAULT 'unknown',
    "process_name" VARCHAR(200),
    "version" VARCHAR(100),
    "source" "asset_source" NOT NULL DEFAULT 'manual',
    "last_discovered_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "asset_services_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ports" (
    "id" UUID NOT NULL,
    "asset_id" UUID NOT NULL,
    "port_number" INTEGER NOT NULL,
    "protocol" "port_protocol" NOT NULL DEFAULT 'tcp',
    "listening_status" "listening_status" NOT NULL DEFAULT 'unknown',
    "process_name" VARCHAR(200),
    "service_name" VARCHAR(150),
    "bind_address" VARCHAR(100) NOT NULL DEFAULT '0.0.0.0',
    "description" VARCHAR(500),
    "source" "asset_source" NOT NULL DEFAULT 'manual',
    "is_firewall_rule" BOOLEAN NOT NULL DEFAULT false,
    "last_discovered_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "web_services" (
    "id" UUID NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "application_id" UUID,
    "asset_id" UUID,
    "url" VARCHAR(500) NOT NULL,
    "protocol" VARCHAR(20) NOT NULL DEFAULT 'https',
    "port" INTEGER,
    "path" VARCHAR(500),
    "auth_type" VARCHAR(100),
    "environment_id" UUID,
    "status" VARCHAR(50) NOT NULL DEFAULT 'active',
    "description" VARCHAR(1000),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "web_services_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "asset_relationships" (
    "id" UUID NOT NULL,
    "source_asset_id" UUID NOT NULL,
    "target_asset_id" UUID NOT NULL,
    "type" "relationship_type" NOT NULL,
    "verified" BOOLEAN NOT NULL DEFAULT true,
    "confidence" INTEGER,
    "source" "asset_source" NOT NULL DEFAULT 'manual',
    "description" VARCHAR(500),
    "created_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "asset_relationships_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "credential_references" (
    "id" UUID NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "username" VARCHAR(150),
    "encrypted_secret" TEXT NOT NULL,
    "secret_type" VARCHAR(30) NOT NULL DEFAULT 'password',
    "key_version" INTEGER NOT NULL DEFAULT 1,
    "last_used_at" TIMESTAMP(3),
    "rotated_at" TIMESTAMP(3),
    "created_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "credential_references_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "integrations" (
    "id" UUID NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "type" "integration_type" NOT NULL,
    "vendor" VARCHAR(100),
    "endpoint" VARCHAR(500),
    "config" JSONB NOT NULL DEFAULT '{}',
    "credential_id" UUID,
    "is_enabled" BOOLEAN NOT NULL DEFAULT true,
    "connection_status" VARCHAR(30) NOT NULL DEFAULT 'unknown',
    "last_tested_at" TIMESTAMP(3),
    "last_sync_at" TIMESTAMP(3),
    "schedule" VARCHAR(100),
    "created_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "integrations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "discovery_jobs" (
    "id" UUID NOT NULL,
    "source" "asset_source" NOT NULL,
    "integration_id" UUID,
    "status" "job_status" NOT NULL DEFAULT 'pending',
    "mode" "job_mode" NOT NULL DEFAULT 'full',
    "started_at" TIMESTAMP(3),
    "finished_at" TIMESTAMP(3),
    "discovered_count" INTEGER NOT NULL DEFAULT 0,
    "created_count" INTEGER NOT NULL DEFAULT 0,
    "updated_count" INTEGER NOT NULL DEFAULT 0,
    "skipped_count" INTEGER NOT NULL DEFAULT 0,
    "error_count" INTEGER NOT NULL DEFAULT 0,
    "error_details" JSONB,
    "summary" JSONB,
    "triggered_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "discovery_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "discovery_results" (
    "id" UUID NOT NULL,
    "job_id" UUID NOT NULL,
    "entity_type" VARCHAR(50) NOT NULL,
    "external_id" VARCHAR(255),
    "action" "discovery_action" NOT NULL,
    "asset_id" UUID,
    "message" VARCHAR(1000),
    "diff" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "discovery_results_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "discovery_schedules" (
    "id" UUID NOT NULL,
    "integration_id" UUID NOT NULL,
    "cron_expression" VARCHAR(100) NOT NULL,
    "timezone" VARCHAR(100) NOT NULL DEFAULT 'UTC',
    "is_enabled" BOOLEAN NOT NULL DEFAULT true,
    "last_run_at" TIMESTAMP(3),
    "next_run_at" TIMESTAMP(3),
    "created_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "discovery_schedules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "documents" (
    "id" UUID NOT NULL,
    "title" VARCHAR(250) NOT NULL,
    "slug" VARCHAR(280) NOT NULL,
    "category" "document_category" NOT NULL DEFAULT 'other',
    "content" TEXT NOT NULL DEFAULT '',
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "related_asset_id" UUID,
    "environment_id" UUID,
    "owner_id" UUID,
    "is_public" BOOLEAN NOT NULL DEFAULT false,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "document_versions" (
    "id" UUID NOT NULL,
    "document_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "title" VARCHAR(250) NOT NULL,
    "content" TEXT NOT NULL,
    "change_note" VARCHAR(500),
    "created_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "document_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "document_attachments" (
    "id" UUID NOT NULL,
    "document_id" UUID NOT NULL,
    "filename" VARCHAR(255) NOT NULL,
    "mime_type" VARCHAR(150) NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "storage_path" VARCHAR(500) NOT NULL,
    "uploaded_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "document_attachments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "maintenance_records" (
    "id" UUID NOT NULL,
    "asset_id" UUID NOT NULL,
    "title" VARCHAR(250) NOT NULL,
    "description" VARCHAR(5000),
    "type" "maintenance_type" NOT NULL DEFAULT 'preventive',
    "start_time" TIMESTAMP(3) NOT NULL,
    "end_time" TIMESTAMP(3),
    "performed_by" VARCHAR(150),
    "result" "maintenance_result" NOT NULL DEFAULT 'pending',
    "remarks" VARCHAR(5000),
    "created_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "maintenance_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "maintenance_attachments" (
    "id" UUID NOT NULL,
    "maintenance_id" UUID NOT NULL,
    "filename" VARCHAR(255) NOT NULL,
    "mime_type" VARCHAR(150) NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "storage_path" VARCHAR(500) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "maintenance_attachments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" UUID NOT NULL,
    "actor_id" UUID,
    "actor_email" VARCHAR(255),
    "action" VARCHAR(100) NOT NULL,
    "entity_type" VARCHAR(100) NOT NULL,
    "entity_id" VARCHAR(100),
    "changes" JSONB,
    "ip_address" VARCHAR(64),
    "user_agent" VARCHAR(500),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "capacity_snapshots" (
    "id" UUID NOT NULL,
    "entity_type" VARCHAR(50) NOT NULL,
    "entity_id" UUID NOT NULL,
    "total_bytes" BIGINT NOT NULL,
    "used_bytes" BIGINT NOT NULL,
    "free_bytes" BIGINT NOT NULL,
    "usage_percent" DOUBLE PRECISION NOT NULL,
    "captured_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "capacity_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" UUID NOT NULL,
    "user_id" UUID,
    "type" VARCHAR(50) NOT NULL DEFAULT 'system',
    "level" "notification_level" NOT NULL DEFAULT 'info',
    "title" VARCHAR(250) NOT NULL,
    "message" VARCHAR(2000) NOT NULL,
    "link" VARCHAR(500),
    "is_read" BOOLEAN NOT NULL DEFAULT false,
    "read_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "import_jobs" (
    "id" UUID NOT NULL,
    "type" "import_type" NOT NULL,
    "filename" VARCHAR(255) NOT NULL,
    "status" "import_status" NOT NULL DEFAULT 'pending',
    "total_rows" INTEGER NOT NULL DEFAULT 0,
    "created_rows" INTEGER NOT NULL DEFAULT 0,
    "updated_rows" INTEGER NOT NULL DEFAULT 0,
    "skipped_rows" INTEGER NOT NULL DEFAULT 0,
    "error_rows" INTEGER NOT NULL DEFAULT 0,
    "mapping" JSONB,
    "error_report" JSONB,
    "created_by_id" UUID,
    "started_at" TIMESTAMP(3),
    "finished_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "import_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "import_row_errors" (
    "id" UUID NOT NULL,
    "job_id" UUID NOT NULL,
    "row_number" INTEGER NOT NULL,
    "field" VARCHAR(100),
    "message" VARCHAR(1000) NOT NULL,
    "raw_data" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "import_row_errors_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE INDEX "users_deleted_at_idx" ON "users"("deleted_at");

-- CreateIndex
CREATE UNIQUE INDEX "roles_name_key" ON "roles"("name");

-- CreateIndex
CREATE UNIQUE INDEX "roles_slug_key" ON "roles"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "permissions_key_key" ON "permissions"("key");

-- CreateIndex
CREATE INDEX "permissions_module_idx" ON "permissions"("module");

-- CreateIndex
CREATE INDEX "role_permissions_permission_id_idx" ON "role_permissions"("permission_id");

-- CreateIndex
CREATE UNIQUE INDEX "role_permissions_role_id_permission_id_key" ON "role_permissions"("role_id", "permission_id");

-- CreateIndex
CREATE INDEX "user_roles_role_id_idx" ON "user_roles"("role_id");

-- CreateIndex
CREATE UNIQUE INDEX "user_roles_user_id_role_id_key" ON "user_roles"("user_id", "role_id");

-- CreateIndex
CREATE UNIQUE INDEX "refresh_tokens_token_hash_key" ON "refresh_tokens"("token_hash");

-- CreateIndex
CREATE INDEX "refresh_tokens_user_id_idx" ON "refresh_tokens"("user_id");

-- CreateIndex
CREATE INDEX "refresh_tokens_family_id_idx" ON "refresh_tokens"("family_id");

-- CreateIndex
CREATE INDEX "refresh_tokens_expires_at_idx" ON "refresh_tokens"("expires_at");

-- CreateIndex
CREATE INDEX "login_attempts_email_created_at_idx" ON "login_attempts"("email", "created_at");

-- CreateIndex
CREATE INDEX "login_attempts_ip_address_created_at_idx" ON "login_attempts"("ip_address", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "system_settings_key_key" ON "system_settings"("key");

-- CreateIndex
CREATE UNIQUE INDEX "asset_types_name_key" ON "asset_types"("name");

-- CreateIndex
CREATE UNIQUE INDEX "asset_types_slug_key" ON "asset_types"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "environments_name_key" ON "environments"("name");

-- CreateIndex
CREATE UNIQUE INDEX "environments_slug_key" ON "environments"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "locations_code_key" ON "locations"("code");

-- CreateIndex
CREATE UNIQUE INDEX "racks_location_id_name_key" ON "racks"("location_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "operating_systems_name_version_key" ON "operating_systems"("name", "version");

-- CreateIndex
CREATE INDEX "assets_hostname_idx" ON "assets"("hostname");

-- CreateIndex
CREATE INDEX "assets_asset_tag_idx" ON "assets"("asset_tag");

-- CreateIndex
CREATE INDEX "assets_serial_number_idx" ON "assets"("serial_number");

-- CreateIndex
CREATE INDEX "assets_primary_ip_idx" ON "assets"("primary_ip");

-- CreateIndex
CREATE INDEX "assets_management_ip_idx" ON "assets"("management_ip");

-- CreateIndex
CREATE INDEX "assets_status_idx" ON "assets"("status");

-- CreateIndex
CREATE INDEX "assets_environment_id_idx" ON "assets"("environment_id");

-- CreateIndex
CREATE INDEX "assets_asset_type_id_idx" ON "assets"("asset_type_id");

-- CreateIndex
CREATE INDEX "assets_location_id_idx" ON "assets"("location_id");

-- CreateIndex
CREATE INDEX "assets_last_discovered_at_idx" ON "assets"("last_discovered_at");

-- CreateIndex
CREATE INDEX "assets_deleted_at_idx" ON "assets"("deleted_at");

-- CreateIndex
CREATE INDEX "assets_updated_at_idx" ON "assets"("updated_at");

-- CreateIndex
CREATE UNIQUE INDEX "server_details_asset_id_key" ON "server_details"("asset_id");

-- CreateIndex
CREATE UNIQUE INDEX "virtualization_managers_integration_id_key" ON "virtualization_managers"("integration_id");

-- CreateIndex
CREATE INDEX "datacenters_manager_id_idx" ON "datacenters"("manager_id");

-- CreateIndex
CREATE UNIQUE INDEX "datacenters_manager_id_mo_ref_id_key" ON "datacenters"("manager_id", "mo_ref_id");

-- CreateIndex
CREATE INDEX "clusters_datacenter_id_idx" ON "clusters"("datacenter_id");

-- CreateIndex
CREATE UNIQUE INDEX "clusters_datacenter_id_mo_ref_id_key" ON "clusters"("datacenter_id", "mo_ref_id");

-- CreateIndex
CREATE UNIQUE INDEX "hypervisors_asset_id_key" ON "hypervisors"("asset_id");

-- CreateIndex
CREATE INDEX "hypervisors_cluster_id_idx" ON "hypervisors"("cluster_id");

-- CreateIndex
CREATE UNIQUE INDEX "hypervisors_manager_id_mo_ref_id_key" ON "hypervisors"("manager_id", "mo_ref_id");

-- CreateIndex
CREATE UNIQUE INDEX "virtual_machines_asset_id_key" ON "virtual_machines"("asset_id");

-- CreateIndex
CREATE UNIQUE INDEX "virtual_machines_bios_uuid_key" ON "virtual_machines"("bios_uuid");

-- CreateIndex
CREATE UNIQUE INDEX "virtual_machines_instance_uuid_key" ON "virtual_machines"("instance_uuid");

-- CreateIndex
CREATE INDEX "virtual_machines_hypervisor_id_idx" ON "virtual_machines"("hypervisor_id");

-- CreateIndex
CREATE INDEX "virtual_machines_cluster_id_idx" ON "virtual_machines"("cluster_id");

-- CreateIndex
CREATE UNIQUE INDEX "datastores_asset_id_key" ON "datastores"("asset_id");

-- CreateIndex
CREATE INDEX "datastores_cluster_id_idx" ON "datastores"("cluster_id");

-- CreateIndex
CREATE UNIQUE INDEX "datastores_manager_id_mo_ref_id_key" ON "datastores"("manager_id", "mo_ref_id");

-- CreateIndex
CREATE INDEX "vm_datastores_datastore_id_idx" ON "vm_datastores"("datastore_id");

-- CreateIndex
CREATE UNIQUE INDEX "vm_datastores_virtual_machine_id_datastore_id_key" ON "vm_datastores"("virtual_machine_id", "datastore_id");

-- CreateIndex
CREATE UNIQUE INDEX "storage_systems_asset_id_key" ON "storage_systems"("asset_id");

-- CreateIndex
CREATE INDEX "storage_systems_vendor_idx" ON "storage_systems"("vendor");

-- CreateIndex
CREATE INDEX "storage_systems_deleted_at_idx" ON "storage_systems"("deleted_at");

-- CreateIndex
CREATE UNIQUE INDEX "storage_pools_storage_system_id_name_key" ON "storage_pools"("storage_system_id", "name");

-- CreateIndex
CREATE INDEX "storage_volumes_storage_pool_id_idx" ON "storage_volumes"("storage_pool_id");

-- CreateIndex
CREATE UNIQUE INDEX "storage_volumes_storage_system_id_name_key" ON "storage_volumes"("storage_system_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "storage_host_mappings_volume_id_host_name_key" ON "storage_host_mappings"("volume_id", "host_name");

-- CreateIndex
CREATE UNIQUE INDEX "network_devices_asset_id_key" ON "network_devices"("asset_id");

-- CreateIndex
CREATE INDEX "network_devices_deleted_at_idx" ON "network_devices"("deleted_at");

-- CreateIndex
CREATE UNIQUE INDEX "vlans_vlan_id_key" ON "vlans"("vlan_id");

-- CreateIndex
CREATE UNIQUE INDEX "subnets_cidr_key" ON "subnets"("cidr");

-- CreateIndex
CREATE INDEX "subnets_vlan_id_idx" ON "subnets"("vlan_id");

-- CreateIndex
CREATE INDEX "network_interfaces_mac_address_idx" ON "network_interfaces"("mac_address");

-- CreateIndex
CREATE UNIQUE INDEX "network_interfaces_asset_id_name_key" ON "network_interfaces"("asset_id", "name");

-- CreateIndex
CREATE INDEX "ip_addresses_address_idx" ON "ip_addresses"("address");

-- CreateIndex
CREATE INDEX "ip_addresses_asset_id_idx" ON "ip_addresses"("asset_id");

-- CreateIndex
CREATE INDEX "ip_addresses_assignment_status_idx" ON "ip_addresses"("assignment_status");

-- CreateIndex
CREATE UNIQUE INDEX "ip_addresses_address_subnet_id_key" ON "ip_addresses"("address", "subnet_id");

-- CreateIndex
CREATE UNIQUE INDEX "applications_code_key" ON "applications"("code");

-- CreateIndex
CREATE INDEX "applications_deleted_at_idx" ON "applications"("deleted_at");

-- CreateIndex
CREATE INDEX "applications_name_idx" ON "applications"("name");

-- CreateIndex
CREATE INDEX "application_servers_asset_id_idx" ON "application_servers"("asset_id");

-- CreateIndex
CREATE UNIQUE INDEX "application_servers_application_id_asset_id_role_key" ON "application_servers"("application_id", "asset_id", "role");

-- CreateIndex
CREATE INDEX "application_urls_application_id_idx" ON "application_urls"("application_id");

-- CreateIndex
CREATE INDEX "application_dependencies_depends_on_application_id_idx" ON "application_dependencies"("depends_on_application_id");

-- CreateIndex
CREATE UNIQUE INDEX "application_dependencies_application_id_depends_on_applicat_key" ON "application_dependencies"("application_id", "depends_on_application_id");

-- CreateIndex
CREATE INDEX "services_name_idx" ON "services"("name");

-- CreateIndex
CREATE UNIQUE INDEX "services_name_version_key" ON "services"("name", "version");

-- CreateIndex
CREATE INDEX "asset_services_service_id_idx" ON "asset_services"("service_id");

-- CreateIndex
CREATE UNIQUE INDEX "asset_services_asset_id_service_id_key" ON "asset_services"("asset_id", "service_id");

-- CreateIndex
CREATE INDEX "ports_port_number_idx" ON "ports"("port_number");

-- CreateIndex
CREATE INDEX "ports_service_name_idx" ON "ports"("service_name");

-- CreateIndex
CREATE UNIQUE INDEX "ports_asset_id_port_number_protocol_bind_address_key" ON "ports"("asset_id", "port_number", "protocol", "bind_address");

-- CreateIndex
CREATE INDEX "web_services_application_id_idx" ON "web_services"("application_id");

-- CreateIndex
CREATE INDEX "web_services_asset_id_idx" ON "web_services"("asset_id");

-- CreateIndex
CREATE INDEX "asset_relationships_target_asset_id_idx" ON "asset_relationships"("target_asset_id");

-- CreateIndex
CREATE UNIQUE INDEX "asset_relationships_source_asset_id_target_asset_id_type_key" ON "asset_relationships"("source_asset_id", "target_asset_id", "type");

-- CreateIndex
CREATE UNIQUE INDEX "credential_references_name_key" ON "credential_references"("name");

-- CreateIndex
CREATE INDEX "integrations_type_idx" ON "integrations"("type");

-- CreateIndex
CREATE INDEX "integrations_deleted_at_idx" ON "integrations"("deleted_at");

-- CreateIndex
CREATE INDEX "discovery_jobs_status_created_at_idx" ON "discovery_jobs"("status", "created_at");

-- CreateIndex
CREATE INDEX "discovery_jobs_integration_id_idx" ON "discovery_jobs"("integration_id");

-- CreateIndex
CREATE INDEX "discovery_results_job_id_action_idx" ON "discovery_results"("job_id", "action");

-- CreateIndex
CREATE INDEX "discovery_results_asset_id_idx" ON "discovery_results"("asset_id");

-- CreateIndex
CREATE INDEX "discovery_schedules_integration_id_idx" ON "discovery_schedules"("integration_id");

-- CreateIndex
CREATE INDEX "documents_category_idx" ON "documents"("category");

-- CreateIndex
CREATE INDEX "documents_deleted_at_idx" ON "documents"("deleted_at");

-- CreateIndex
CREATE UNIQUE INDEX "document_versions_document_id_version_key" ON "document_versions"("document_id", "version");

-- CreateIndex
CREATE INDEX "document_attachments_document_id_idx" ON "document_attachments"("document_id");

-- CreateIndex
CREATE INDEX "maintenance_records_asset_id_start_time_idx" ON "maintenance_records"("asset_id", "start_time");

-- CreateIndex
CREATE INDEX "maintenance_records_deleted_at_idx" ON "maintenance_records"("deleted_at");

-- CreateIndex
CREATE INDEX "maintenance_attachments_maintenance_id_idx" ON "maintenance_attachments"("maintenance_id");

-- CreateIndex
CREATE INDEX "audit_logs_entity_type_entity_id_idx" ON "audit_logs"("entity_type", "entity_id");

-- CreateIndex
CREATE INDEX "audit_logs_created_at_idx" ON "audit_logs"("created_at");

-- CreateIndex
CREATE INDEX "audit_logs_actor_id_idx" ON "audit_logs"("actor_id");

-- CreateIndex
CREATE INDEX "capacity_snapshots_entity_type_entity_id_captured_at_idx" ON "capacity_snapshots"("entity_type", "entity_id", "captured_at");

-- CreateIndex
CREATE INDEX "notifications_user_id_is_read_idx" ON "notifications"("user_id", "is_read");

-- CreateIndex
CREATE INDEX "import_jobs_created_at_idx" ON "import_jobs"("created_at");

-- CreateIndex
CREATE INDEX "import_row_errors_job_id_idx" ON "import_row_errors"("job_id");

-- AddForeignKey
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_permission_id_fkey" FOREIGN KEY ("permission_id") REFERENCES "permissions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refresh_tokens" ADD CONSTRAINT "refresh_tokens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "racks" ADD CONSTRAINT "racks_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assets" ADD CONSTRAINT "assets_asset_type_id_fkey" FOREIGN KEY ("asset_type_id") REFERENCES "asset_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assets" ADD CONSTRAINT "assets_environment_id_fkey" FOREIGN KEY ("environment_id") REFERENCES "environments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assets" ADD CONSTRAINT "assets_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "locations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assets" ADD CONSTRAINT "assets_rack_id_fkey" FOREIGN KEY ("rack_id") REFERENCES "racks"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assets" ADD CONSTRAINT "assets_operating_system_id_fkey" FOREIGN KEY ("operating_system_id") REFERENCES "operating_systems"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assets" ADD CONSTRAINT "assets_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assets" ADD CONSTRAINT "assets_updated_by_id_fkey" FOREIGN KEY ("updated_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "server_details" ADD CONSTRAINT "server_details_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "assets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "virtualization_managers" ADD CONSTRAINT "virtualization_managers_integration_id_fkey" FOREIGN KEY ("integration_id") REFERENCES "integrations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "datacenters" ADD CONSTRAINT "datacenters_manager_id_fkey" FOREIGN KEY ("manager_id") REFERENCES "virtualization_managers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clusters" ADD CONSTRAINT "clusters_datacenter_id_fkey" FOREIGN KEY ("datacenter_id") REFERENCES "datacenters"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hypervisors" ADD CONSTRAINT "hypervisors_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "assets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hypervisors" ADD CONSTRAINT "hypervisors_manager_id_fkey" FOREIGN KEY ("manager_id") REFERENCES "virtualization_managers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hypervisors" ADD CONSTRAINT "hypervisors_cluster_id_fkey" FOREIGN KEY ("cluster_id") REFERENCES "clusters"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "virtual_machines" ADD CONSTRAINT "virtual_machines_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "assets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "virtual_machines" ADD CONSTRAINT "virtual_machines_hypervisor_id_fkey" FOREIGN KEY ("hypervisor_id") REFERENCES "hypervisors"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "virtual_machines" ADD CONSTRAINT "virtual_machines_cluster_id_fkey" FOREIGN KEY ("cluster_id") REFERENCES "clusters"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "virtual_machines" ADD CONSTRAINT "virtual_machines_manager_id_fkey" FOREIGN KEY ("manager_id") REFERENCES "virtualization_managers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "datastores" ADD CONSTRAINT "datastores_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "assets"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "datastores" ADD CONSTRAINT "datastores_manager_id_fkey" FOREIGN KEY ("manager_id") REFERENCES "virtualization_managers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "datastores" ADD CONSTRAINT "datastores_cluster_id_fkey" FOREIGN KEY ("cluster_id") REFERENCES "clusters"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vm_datastores" ADD CONSTRAINT "vm_datastores_virtual_machine_id_fkey" FOREIGN KEY ("virtual_machine_id") REFERENCES "virtual_machines"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vm_datastores" ADD CONSTRAINT "vm_datastores_datastore_id_fkey" FOREIGN KEY ("datastore_id") REFERENCES "datastores"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "storage_systems" ADD CONSTRAINT "storage_systems_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "assets"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "storage_systems" ADD CONSTRAINT "storage_systems_environment_id_fkey" FOREIGN KEY ("environment_id") REFERENCES "environments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "storage_systems" ADD CONSTRAINT "storage_systems_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "locations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "storage_systems" ADD CONSTRAINT "storage_systems_integration_id_fkey" FOREIGN KEY ("integration_id") REFERENCES "integrations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "storage_pools" ADD CONSTRAINT "storage_pools_storage_system_id_fkey" FOREIGN KEY ("storage_system_id") REFERENCES "storage_systems"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "storage_volumes" ADD CONSTRAINT "storage_volumes_storage_system_id_fkey" FOREIGN KEY ("storage_system_id") REFERENCES "storage_systems"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "storage_volumes" ADD CONSTRAINT "storage_volumes_storage_pool_id_fkey" FOREIGN KEY ("storage_pool_id") REFERENCES "storage_pools"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "storage_host_mappings" ADD CONSTRAINT "storage_host_mappings_volume_id_fkey" FOREIGN KEY ("volume_id") REFERENCES "storage_volumes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "network_devices" ADD CONSTRAINT "network_devices_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "assets"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "network_devices" ADD CONSTRAINT "network_devices_environment_id_fkey" FOREIGN KEY ("environment_id") REFERENCES "environments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "network_devices" ADD CONSTRAINT "network_devices_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "locations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vlans" ADD CONSTRAINT "vlans_environment_id_fkey" FOREIGN KEY ("environment_id") REFERENCES "environments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subnets" ADD CONSTRAINT "subnets_vlan_id_fkey" FOREIGN KEY ("vlan_id") REFERENCES "vlans"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subnets" ADD CONSTRAINT "subnets_environment_id_fkey" FOREIGN KEY ("environment_id") REFERENCES "environments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "network_interfaces" ADD CONSTRAINT "network_interfaces_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "assets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "network_interfaces" ADD CONSTRAINT "network_interfaces_vlan_id_fkey" FOREIGN KEY ("vlan_id") REFERENCES "vlans"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ip_addresses" ADD CONSTRAINT "ip_addresses_subnet_id_fkey" FOREIGN KEY ("subnet_id") REFERENCES "subnets"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ip_addresses" ADD CONSTRAINT "ip_addresses_vlan_id_fkey" FOREIGN KEY ("vlan_id") REFERENCES "vlans"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ip_addresses" ADD CONSTRAINT "ip_addresses_environment_id_fkey" FOREIGN KEY ("environment_id") REFERENCES "environments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ip_addresses" ADD CONSTRAINT "ip_addresses_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "assets"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ip_addresses" ADD CONSTRAINT "ip_addresses_interface_id_fkey" FOREIGN KEY ("interface_id") REFERENCES "network_interfaces"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "applications" ADD CONSTRAINT "applications_environment_id_fkey" FOREIGN KEY ("environment_id") REFERENCES "environments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "application_servers" ADD CONSTRAINT "application_servers_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "applications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "application_servers" ADD CONSTRAINT "application_servers_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "assets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "application_servers" ADD CONSTRAINT "application_servers_environment_id_fkey" FOREIGN KEY ("environment_id") REFERENCES "environments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "application_urls" ADD CONSTRAINT "application_urls_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "applications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "application_dependencies" ADD CONSTRAINT "application_dependencies_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "applications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "application_dependencies" ADD CONSTRAINT "application_dependencies_depends_on_application_id_fkey" FOREIGN KEY ("depends_on_application_id") REFERENCES "applications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asset_services" ADD CONSTRAINT "asset_services_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "assets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asset_services" ADD CONSTRAINT "asset_services_service_id_fkey" FOREIGN KEY ("service_id") REFERENCES "services"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ports" ADD CONSTRAINT "ports_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "assets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "web_services" ADD CONSTRAINT "web_services_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "applications"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "web_services" ADD CONSTRAINT "web_services_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "assets"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "web_services" ADD CONSTRAINT "web_services_environment_id_fkey" FOREIGN KEY ("environment_id") REFERENCES "environments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asset_relationships" ADD CONSTRAINT "asset_relationships_source_asset_id_fkey" FOREIGN KEY ("source_asset_id") REFERENCES "assets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asset_relationships" ADD CONSTRAINT "asset_relationships_target_asset_id_fkey" FOREIGN KEY ("target_asset_id") REFERENCES "assets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asset_relationships" ADD CONSTRAINT "asset_relationships_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "credential_references" ADD CONSTRAINT "credential_references_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "integrations" ADD CONSTRAINT "integrations_credential_id_fkey" FOREIGN KEY ("credential_id") REFERENCES "credential_references"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "integrations" ADD CONSTRAINT "integrations_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "discovery_jobs" ADD CONSTRAINT "discovery_jobs_integration_id_fkey" FOREIGN KEY ("integration_id") REFERENCES "integrations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "discovery_jobs" ADD CONSTRAINT "discovery_jobs_triggered_by_id_fkey" FOREIGN KEY ("triggered_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "discovery_results" ADD CONSTRAINT "discovery_results_job_id_fkey" FOREIGN KEY ("job_id") REFERENCES "discovery_jobs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "discovery_results" ADD CONSTRAINT "discovery_results_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "assets"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "discovery_schedules" ADD CONSTRAINT "discovery_schedules_integration_id_fkey" FOREIGN KEY ("integration_id") REFERENCES "integrations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "discovery_schedules" ADD CONSTRAINT "discovery_schedules_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "documents" ADD CONSTRAINT "documents_related_asset_id_fkey" FOREIGN KEY ("related_asset_id") REFERENCES "assets"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "documents" ADD CONSTRAINT "documents_environment_id_fkey" FOREIGN KEY ("environment_id") REFERENCES "environments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "documents" ADD CONSTRAINT "documents_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_versions" ADD CONSTRAINT "document_versions_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "documents"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_versions" ADD CONSTRAINT "document_versions_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_attachments" ADD CONSTRAINT "document_attachments_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "documents"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_attachments" ADD CONSTRAINT "document_attachments_uploaded_by_id_fkey" FOREIGN KEY ("uploaded_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "maintenance_records" ADD CONSTRAINT "maintenance_records_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "assets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "maintenance_records" ADD CONSTRAINT "maintenance_records_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "maintenance_attachments" ADD CONSTRAINT "maintenance_attachments_maintenance_id_fkey" FOREIGN KEY ("maintenance_id") REFERENCES "maintenance_records"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "import_jobs" ADD CONSTRAINT "import_jobs_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "import_row_errors" ADD CONSTRAINT "import_row_errors_job_id_fkey" FOREIGN KEY ("job_id") REFERENCES "import_jobs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------
-- Hand-maintained SQL
-- ---------------------------------------------------------------------------

-- Trigram search support (used by global search and list filters).
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- Soft deletion must not block re-use of business identifiers, so uniqueness is
-- enforced with partial unique indexes rather than table constraints.
CREATE UNIQUE INDEX "assets_asset_tag_active_key" ON "assets" ("asset_tag") WHERE "asset_tag" IS NOT NULL AND "deleted_at" IS NULL;
CREATE UNIQUE INDEX "assets_serial_number_active_key" ON "assets" ("serial_number") WHERE "serial_number" IS NOT NULL AND "deleted_at" IS NULL;
CREATE UNIQUE INDEX "documents_slug_active_key" ON "documents" ("slug") WHERE "deleted_at" IS NULL;
CREATE UNIQUE INDEX "storage_systems_name_active_key" ON "storage_systems" ("name") WHERE "deleted_at" IS NULL;
CREATE UNIQUE INDEX "integrations_name_active_key" ON "integrations" ("name") WHERE "deleted_at" IS NULL;
CREATE UNIQUE INDEX "virtualization_managers_name_active_key" ON "virtualization_managers" ("name") WHERE "deleted_at" IS NULL;

-- Fuzzy/fast text search indexes.
CREATE INDEX "assets_hostname_trgm_idx" ON "assets" USING GIN ("hostname" gin_trgm_ops);
CREATE INDEX "assets_display_name_trgm_idx" ON "assets" USING GIN ("display_name" gin_trgm_ops);
CREATE INDEX "assets_asset_tag_trgm_idx" ON "assets" USING GIN ("asset_tag" gin_trgm_ops);
CREATE INDEX "assets_serial_number_trgm_idx" ON "assets" USING GIN ("serial_number" gin_trgm_ops);
CREATE INDEX "assets_primary_ip_trgm_idx" ON "assets" USING GIN ("primary_ip" gin_trgm_ops);
CREATE INDEX "applications_name_trgm_idx" ON "applications" USING GIN ("name" gin_trgm_ops);
CREATE INDEX "applications_code_trgm_idx" ON "applications" USING GIN ("code" gin_trgm_ops);
CREATE INDEX "storage_systems_name_trgm_idx" ON "storage_systems" USING GIN ("name" gin_trgm_ops);
CREATE INDEX "services_name_trgm_idx" ON "services" USING GIN ("name" gin_trgm_ops);
CREATE INDEX "documents_title_trgm_idx" ON "documents" USING GIN ("title" gin_trgm_ops);
CREATE INDEX "ip_addresses_address_trgm_idx" ON "ip_addresses" USING GIN ("address" gin_trgm_ops);
