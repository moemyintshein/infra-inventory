import { z } from "zod";
import { CONNECTION_STATES, POWER_STATES } from "../enums";
import { nullableUuid, optionalBoolean, optionalInt, optionalIp, optionalText } from "../fields";

/**
 * Manual VMware inventory entry.
 *
 * Records created here are indistinguishable from synchronised ones apart from
 * `lastSyncAt` remaining empty and `source` staying manual on the linked asset,
 * so the Phase 3 adapter can adopt them by MoRef / BIOS UUID.
 */

const name = (max = 200) => z.string().trim().min(1, "Name is required").max(max);

export const virtualizationManagerCreateSchema = z.object({
  name: name(150),
  endpoint: z.url("Enter a valid endpoint URL, e.g. https://vcenter.example.com").max(500),
  version: optionalText(100),
  managementIp: optionalIp,
  integrationId: nullableUuid,
  connectionStatus: z.enum(CONNECTION_STATES).default("unknown"),
});

export const virtualizationManagerUpdateSchema = virtualizationManagerCreateSchema.partial().extend({
  name: name(150).optional(),
  endpoint: z.url("Enter a valid endpoint URL").max(500).optional(),
  // `.partial()` on a field with `.default()` still injects the default, which
  // would silently reset the value on every PATCH.
  connectionStatus: z.enum(CONNECTION_STATES).optional(),
});

export const datacenterCreateSchema = z.object({
  managerId: z.string().uuid("Select a vCenter"),
  name: name(200),
  moRefId: optionalText(100),
});

export const datacenterUpdateSchema = z.object({
  name: name(200).optional(),
  moRefId: optionalText(100),
});

export const clusterCreateSchema = z.object({
  datacenterId: z.string().uuid("Select a datacenter"),
  name: name(200),
  moRefId: optionalText(100),
  haEnabled: z.boolean().optional().default(false),
  drsEnabled: z.boolean().optional().default(false),
  cpuCores: optionalInt(0, 1_000_000),
  memoryMb: optionalInt(0, 100_000_000),
});

export const clusterUpdateSchema = z.object({
  name: name(200).optional(),
  moRefId: optionalText(100),
  haEnabled: optionalBoolean,
  drsEnabled: optionalBoolean,
  cpuCores: optionalInt(0, 1_000_000),
  memoryMb: optionalInt(0, 100_000_000),
});

/** Shared fields for host and VM entry: link an asset or create one. */
const virtualizationAssetFields = {
  assetId: nullableUuid,
  hostname: optionalText(253),
  displayName: optionalText(200),
  managementIp: optionalIp,
  environmentId: nullableUuid,
  locationId: nullableUuid,
  assetCode: optionalText(100),
  assetCategory: optionalText(100),
};

export const hypervisorCreateSchema = z.object({
  ...virtualizationAssetFields,
  managerId: nullableUuid,
  clusterId: nullableUuid,
  version: optionalText(100),
  buildNumber: optionalText(50),
  connectionState: z.enum(CONNECTION_STATES).default("unknown"),
  cpuModel: optionalText(200),
  cpuCores: optionalInt(0, 1_000_000),
  memoryMb: optionalInt(0, 100_000_000),
  moRefId: optionalText(100),
});

export const hypervisorUpdateSchema = hypervisorCreateSchema.partial().extend({
  connectionState: z.enum(CONNECTION_STATES).optional(),
});

export const virtualMachineCreateSchema = z.object({
  ...virtualizationAssetFields,
  managerId: nullableUuid,
  clusterId: nullableUuid,
  hypervisorId: nullableUuid,
  guestOs: optionalText(200),
  guestOsVersion: optionalText(100),
  powerState: z.enum(POWER_STATES).default("unknown"),
  vcpu: optionalInt(0, 1024),
  memoryMb: optionalInt(0, 100_000_000),
  provisionedDiskBytes: optionalInt(0, Number.MAX_SAFE_INTEGER),
  usedDiskBytes: optionalInt(0, Number.MAX_SAFE_INTEGER),
  biosUuid: optionalText(100),
  instanceUuid: optionalText(100),
  moRefId: optionalText(100),
  toolsStatus: optionalText(50),
  datastoreIds: z.array(z.string().uuid()).max(20).optional().default([]),
});

export const virtualMachineUpdateSchema = virtualMachineCreateSchema.partial().extend({
  powerState: z.enum(POWER_STATES).optional(),
  // An absent list must mean "leave the mapping untouched", not "remove all".
  datastoreIds: z.array(z.string().uuid()).max(20).optional(),
});

export const datastoreCreateSchema = z.object({
  assetId: nullableUuid,
  managerId: nullableUuid,
  clusterId: nullableUuid,
  name: name(200),
  type: optionalText(50),
  accessType: optionalText(50),
  capacityBytes: optionalInt(0, Number.MAX_SAFE_INTEGER),
  usedBytes: optionalInt(0, Number.MAX_SAFE_INTEGER),
  freeBytes: optionalInt(0, Number.MAX_SAFE_INTEGER),
  moRefId: optionalText(100),
});

export const datastoreUpdateSchema = datastoreCreateSchema.partial().extend({
  name: name(200).optional(),
});

export const vmwareQueryFilters = ["powerState", "connectionState", "clusterId", "hypervisorId", "managerId"] as const;
