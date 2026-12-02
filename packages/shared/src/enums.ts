/**
 * Canonical enum values shared by the API and the UI.
 * These strings must stay in sync with backend/prisma/schema.prisma.
 */

export const ASSET_CATEGORIES = [
  "physical_server",
  "virtual_machine",
  "hypervisor",
  "vcenter",
  "datacenter",
  "cluster",
  "datastore",
  "storage_system",
  "storage_pool",
  "storage_volume",
  "network_switch",
  "firewall",
  "load_balancer",
  "router",
  "backup_appliance",
  "kubernetes_cluster",
  "kubernetes_node",
  "kubernetes_workload",
  "other",
] as const;
export type AssetCategory = (typeof ASSET_CATEGORIES)[number];

export const ASSET_STATUSES = [
  "active",
  "inactive",
  "maintenance",
  "provisioning",
  "retired",
  "archived",
  "unknown",
] as const;
export type AssetStatus = (typeof ASSET_STATUSES)[number];

export const ASSET_SOURCES = [
  "manual",
  "ansible",
  "vmware",
  "storage_api",
  "network_api",
  "kubernetes",
  "import",
  "other",
] as const;
export type AssetSource = (typeof ASSET_SOURCES)[number];

export const HEALTH_STATUSES = ["unknown", "healthy", "warning", "critical"] as const;
export type HealthStatus = (typeof HEALTH_STATUSES)[number];

export const CRITICALITIES = ["low", "medium", "high", "critical"] as const;
export type Criticality = (typeof CRITICALITIES)[number];

export const APPLICATION_STATUSES = ["active", "inactive", "maintenance", "retired", "decommissioned"] as const;
export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];

export const RELATIONSHIP_TYPES = [
  "runs_on",
  "hosted_by",
  "depends_on",
  "connected_to",
  "uses_storage_from",
  "communicates_with",
  "owned_by",
  "managed_by",
  "backup_of",
] as const;
export type RelationshipType = (typeof RELATIONSHIP_TYPES)[number];

export const DISCOVERY_STATUSES = [
  "pending",
  "running",
  "completed",
  "partially_completed",
  "failed",
  "cancelled",
] as const;
export type DiscoveryStatus = (typeof DISCOVERY_STATUSES)[number];

export const INTEGRATION_TYPES = [
  "ansible",
  "vmware",
  "storage_powerstore",
  "storage_unity",
  "storage_powerprotect",
  "network",
  "kubernetes",
  "device_import",
] as const;
export type IntegrationType = (typeof INTEGRATION_TYPES)[number];

export const STORAGE_ADAPTERS = [
  "powerstore",
  "unity",
  "powerprotect",
  "generic_san",
  "nas",
  "other",
] as const;
export type StorageAdapter = (typeof STORAGE_ADAPTERS)[number];

export const DEVICE_ROLES = ["switch", "router", "firewall", "load_balancer", "other"] as const;
export type DeviceRole = (typeof DEVICE_ROLES)[number];

export const INTERFACE_TYPES = [
  "ethernet",
  "fibre_channel",
  "vlan",
  "loopback",
  "bond",
  "bridge",
  "virtual",
  "other",
] as const;
export type InterfaceType = (typeof INTERFACE_TYPES)[number];

export const INTERFACE_STATUSES = ["up", "down", "disabled", "unknown"] as const;
export type InterfaceStatus = (typeof INTERFACE_STATUSES)[number];

export const IP_ASSIGNMENT_STATUSES = ["available", "reserved", "assigned", "dhcp", "unknown"] as const;
export type IpAssignmentStatus = (typeof IP_ASSIGNMENT_STATUSES)[number];

export const POWER_STATES = ["powered_on", "powered_off", "suspended", "unknown"] as const;
export type PowerState = (typeof POWER_STATES)[number];

export const CONNECTION_STATES = ["connected", "disconnected", "not_responding", "unknown"] as const;
export type ConnectionState = (typeof CONNECTION_STATES)[number];

export const MAINTENANCE_TYPES = [
  "preventive",
  "corrective",
  "emergency",
  "inspection",
  "upgrade",
  "other",
] as const;
export type MaintenanceType = (typeof MAINTENANCE_TYPES)[number];

export const MAINTENANCE_RESULTS = ["success", "partial", "failed", "pending"] as const;
export type MaintenanceResult = (typeof MAINTENANCE_RESULTS)[number];

export const DOCUMENT_CATEGORIES = [
  "server_configuration",
  "application_configuration",
  "storage_configuration",
  "network_configuration",
  "troubleshooting",
  "sop",
  "backup_procedure",
  "recovery_procedure",
  "maintenance_procedure",
  "other",
] as const;
export type DocumentCategory = (typeof DOCUMENT_CATEGORIES)[number];

export const SERVICE_STARTUP_TYPES = ["automatic", "automatic_delayed", "manual", "disabled", "unknown"] as const;
export const RUNNING_STATUSES = ["running", "stopped", "failed", "unknown"] as const;
export const PORT_PROTOCOLS = ["tcp", "udp"] as const;
export const LISTENING_STATUSES = ["listening", "not_listening", "unknown"] as const;
export const IMPORT_TYPES = ["server", "storage", "network", "application", "ip"] as const;
export const IMPORT_STATUSES = ["pending", "validated", "completed", "failed"] as const;

/** Human-readable labels used across tables, badges and selects. */
export const LABELS: Record<string, string> = {
  physical_server: "Physical Server",
  virtual_machine: "Virtual Machine",
  hypervisor: "Hypervisor",
  vcenter: "vCenter",
  datacenter: "Datacenter",
  cluster: "Cluster",
  datastore: "Datastore",
  storage_system: "Storage System",
  storage_pool: "Storage Pool",
  storage_volume: "Storage Volume",
  network_switch: "Network Switch",
  firewall: "Firewall",
  load_balancer: "Load Balancer",
  router: "Router",
  backup_appliance: "Backup Appliance",
  other: "Other",
  active: "Active",
  inactive: "Inactive",
  maintenance: "Maintenance",
  provisioning: "Provisioning",
  retired: "Retired",
  archived: "Archived",
  unknown: "Unknown",
  manual: "Manual",
  ansible: "Ansible",
  vmware: "VMware",
  storage_api: "Storage API",
  network_api: "Network API",
  import: "Import",
  healthy: "Healthy",
  warning: "Warning",
  critical: "Critical",
  low: "Low",
  medium: "Medium",
  high: "High",
  decommissioned: "Decommissioned",
  runs_on: "Runs On",
  hosted_by: "Hosted By",
  depends_on: "Depends On",
  connected_to: "Connected To",
  uses_storage_from: "Uses Storage From",
  communicates_with: "Communicates With",
  owned_by: "Owned By",
  managed_by: "Managed By",
  backup_of: "Backup Of",
  powered_on: "Powered On",
  powered_off: "Powered Off",
  suspended: "Suspended",
  connected: "Connected",
  disconnected: "Disconnected",
  not_responding: "Not Responding",
  preventive: "Preventive",
  corrective: "Corrective",
  emergency: "Emergency",
  inspection: "Inspection",
  upgrade: "Upgrade",
  success: "Success",
  partial: "Partially Completed",
  failed: "Failed",
  pending: "Pending",
  completed: "Completed",
  partially_completed: "Partially Completed",
  cancelled: "Cancelled",
  running: "Running",
  stopped: "Stopped",
  switch: "Switch",
  firewall_device: "Firewall",
  tcp: "TCP",
  udp: "UDP",
  listening: "Listening",
  not_listening: "Not Listening",
  available: "Available",
  reserved: "Reserved",
  assigned: "Assigned",
  dhcp: "DHCP",
  automatic: "Automatic",
  automatic_delayed: "Automatic (Delayed)",
  disabled: "Disabled",
  up: "Up",
  down: "Down",
  powerstore: "Dell PowerStore",
  unity: "Dell Unity",
  powerprotect: "Dell PowerProtect DD",
  generic_san: "Generic SAN",
  nas: "NAS",
  ethernet: "Ethernet",
  fibre_channel: "Fibre Channel",
  vlan: "VLAN",
  loopback: "Loopback",
  bond: "Bond",
  bridge: "Bridge",
  virtual: "Virtual",
};

export function labelFor(value: string | null | undefined): string {
  if (!value) return "—";
  return LABELS[value] ?? value.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}
