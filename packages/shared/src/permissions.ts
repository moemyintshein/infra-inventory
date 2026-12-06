/**
 * Permission catalogue — the single source of truth for RBAC.
 *
 * Keys follow `<module>:<action>`. The database permission rows are seeded
 * from this catalogue, and route guards reference the same constants.
 */

export const MODULES = [
  "dashboard",
  "asset",
  "application",
  "vmware",
  "storage",
  "network",
  "kubernetes",
  "service",
  "port",
  "relationship",
  "document",
  "maintenance",
  "tag",
  "discovery",
  "integration",
  "report",
  "import",
  "export",
  "audit",
  "user",
  "role",
  "setting",
  "notification",
] as const;

export type ModuleName = (typeof MODULES)[number];

const INVENTORY_MODULES: ModuleName[] = [
  "asset",
  "application",
  "vmware",
  "storage",
  "network",
  "kubernetes",
  "service",
  "port",
  "relationship",
  "document",
  "maintenance",
  "tag",
];

export const PERMISSIONS = [
  { key: "dashboard:read", module: "dashboard", action: "read", description: "View dashboard metrics" },

  ...INVENTORY_MODULES.flatMap((module) => [
    { key: `${module}:read`, module, action: "read", description: `View ${module} records` },
    { key: `${module}:write`, module, action: "write", description: `Create and update ${module} records` },
    { key: `${module}:delete`, module, action: "delete", description: `Archive and delete ${module} records` },
  ]),

  { key: "discovery:read", module: "discovery", action: "read", description: "View discovery jobs and history" },
  { key: "discovery:run", module: "discovery", action: "run", description: "Trigger and cancel discovery jobs" },
  { key: "integration:read", module: "integration", action: "read", description: "View integrations" },
  { key: "integration:write", module: "integration", action: "write", description: "Create, edit and test integrations" },
  { key: "report:read", module: "report", action: "read", description: "View reports" },
  { key: "import:run", module: "import", action: "run", description: "Run CSV/XLSX imports" },
  { key: "export:run", module: "export", action: "run", description: "Export inventory data" },
  { key: "audit:read", module: "audit", action: "read", description: "View audit logs" },
  { key: "user:manage", module: "user", action: "manage", description: "Manage users" },
  { key: "role:manage", module: "role", action: "manage", description: "Manage roles and permissions" },
  { key: "setting:manage", module: "setting", action: "manage", description: "Manage system settings and reference data" },
  { key: "notification:manage", module: "notification", action: "manage", description: "Manage notification settings" },
] as const;

export type PermissionKey =
  | (typeof PERMISSIONS)[number]["key"]
  | `asset:${string}`
  | `application:${string}`
  | `vmware:${string}`
  | `kubernetes:${string}`
  | `storage:${string}`
  | `network:${string}`
  | `service:${string}`
  | `port:${string}`
  | `relationship:${string}`
  | `document:${string}`
  | `maintenance:${string}`
  | `tag:${string}`;

export const ALL_PERMISSION_KEYS: string[] = PERMISSIONS.map((p) => p.key);

export const ROLE_SLUGS = ["administrator", "engineer", "viewer", "auditor"] as const;
export type RoleSlug = (typeof ROLE_SLUGS)[number];

const READ_ONLY_INVENTORY = INVENTORY_MODULES.map((m) => `${m}:read`);

export const ROLE_DEFINITIONS: Array<{
  slug: RoleSlug;
  name: string;
  description: string;
  permissions: string[];
}> = [
  {
    slug: "administrator",
    name: "Administrator",
    description: "Full access to every module, including users, roles and settings.",
    permissions: ALL_PERMISSION_KEYS,
  },
  {
    slug: "engineer",
    name: "Infrastructure Engineer",
    description: "Manage inventory records, run discovery, import and export.",
    permissions: ALL_PERMISSION_KEYS.filter(
      (key) => !["user:manage", "role:manage", "setting:manage", "integration:write", "audit:read"].includes(key),
    ),
  },
  {
    slug: "viewer",
    name: "Viewer",
    description: "Read-only access to inventory and dashboards.",
    permissions: [...READ_ONLY_INVENTORY, "dashboard:read", "report:read", "notification:manage"],
  },
  {
    slug: "auditor",
    name: "Auditor",
    description: "Read-only access plus audit logs and exports.",
    permissions: [...READ_ONLY_INVENTORY, "dashboard:read", "report:read", "audit:read", "export:run", "notification:manage"],
  },
];
