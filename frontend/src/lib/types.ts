export interface SessionUser {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  isActive: boolean;
  mustChangePassword: boolean;
  authSource: "local" | "ad";
  otpEnabled: boolean;
  roles: Array<{ id: string; name: string; slug: string }>;
  permissions: string[];
  lastLoginAt: string | null;
}

export interface ReferenceItem {
  id: string;
  name: string;
  slug?: string;
  code?: string;
  color?: string;
  category?: string;
  version?: string;
  family?: string;
  description?: string | null;
  sortOrder?: number;
  isSystem?: boolean;
  _count?: Record<string, number>;
  racks?: Array<{ id: string; name: string; locationId: string }>;
}

export interface AssetTypeRef {
  id: string;
  name: string;
  slug?: string;
  category: string;
}

export interface AssetRow {
  id: string;
  assetTag: string | null;
  hostname: string;
  displayName: string | null;
  assetTypeId: string;
  manufacturer: string | null;
  model: string | null;
  serialNumber: string | null;
  managementIp: string | null;
  primaryIp: string | null;
  environmentId: string | null;
  locationId: string | null;
  rackId: string | null;
  rackUnit: string | null;
  operatingSystemId: string | null;
  osVersion: string | null;
  cpuModel: string | null;
  cpuCores: number | null;
  memoryMb: number | null;
  diskBytes: string | null;
  datacenter: string | null;
  ownerName: string | null;
  ownerEmail: string | null;
  ownerPhone: string | null;
  businessApplication: string | null;
  assetCode: string | null;
  assetCategory: string | null;
  description: string | null;
  status: string;
  source: string;
  lastDiscoveredAt: string | null;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
  assetType?: AssetTypeRef;
  environment?: { id: string; name: string; slug?: string; color?: string } | null;
  location?: { id: string; name: string; code?: string } | null;
  rack?: { id: string; name: string } | null;
  operatingSystem?: { id: string; name: string; version: string } | null;
  [key: string]: unknown;
}

export interface Tag {
  id: string;
  name: string;
  slug: string;
  color: string | null;
  description: string | null;
  usageCount?: number;
}

export interface CustomFieldEntry {
  definitionId: string;
  key: string;
  label: string;
  description: string | null;
  fieldType: "text" | "textarea" | "number" | "date" | "boolean" | "select" | "multi_select" | "url" | "email";
  options: string[];
  isRequired: boolean;
  showInList: boolean;
  sortOrder: number;
  value: string | number | boolean | string[] | null;
}

export interface CustomFieldDefinition {
  id: string;
  key: string;
  label: string;
  description: string | null;
  fieldType: CustomFieldEntry["fieldType"];
  assetTypeId: string | null;
  assetType?: { id: string; name: string; category: string } | null;
  options: string[] | null;
  isRequired: boolean;
  isSearchable: boolean;
  showInList: boolean;
  sortOrder: number;
  isActive: boolean;
  _count?: { values: number };
}

export interface SavedView {
  id: string;
  userId: string;
  scope: string;
  name: string;
  filters: Record<string, unknown>;
  sort: string | null;
  columns: string[] | null;
  isShared: boolean;
  isDefault: boolean;
  isOwner: boolean;
  createdAt: string;
  updatedAt: string;
  owner?: { id: string; firstName: string; lastName: string; email: string };
}

export interface AuditLogRow {
  id: string;
  action: string;
  entityType: string;
  entityId: string | null;
  actorEmail: string | null;
  changes: unknown;
  ipAddress: string | null;
  createdAt: string;
  actor?: { id: string; email: string; firstName: string; lastName: string } | null;
}

export interface PaginatedResponse<T> {
  data: T[];
  meta: { page: number; pageSize: number; total: number; totalPages: number };
}

export interface SingleResponse<T> {
  data: T;
}

export const CONNECTION_LABELS: Record<string, string> = {
  connected: "Connected",
  disconnected: "Disconnected",
  not_responding: "Not responding",
  unknown: "Unknown",
};
