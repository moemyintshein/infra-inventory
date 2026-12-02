import { z } from "zod";
import {
  DEVICE_ROLES,
  INTERFACE_STATUSES,
  INTERFACE_TYPES,
  IP_ASSIGNMENT_STATUSES,
} from "../enums";
import {
  ipv4OrIpv6,
  nullableUuid,
  optionalInt,
  optionalIp,
  optionalMac,
  optionalText,
  optionalTextLong,
} from "../fields";

export const networkDeviceCreateSchema = z.object({
  assetId: nullableUuid,
  hostname: optionalText(253),
  managementIp: optionalIp,
  vendor: optionalText(100),
  model: optionalText(150),
  serialNumber: optionalText(150),
  firmware: optionalText(100),
  deviceRole: z.enum(DEVICE_ROLES).default("switch"),
  portCount: optionalInt(0, 100000),
  osVersion: optionalText(100),
  environmentId: nullableUuid,
  locationId: nullableUuid,
  description: optionalTextLong(2000),
});

export const networkDeviceUpdateSchema = networkDeviceCreateSchema.partial().extend({
  deviceRole: z.enum(DEVICE_ROLES).optional(),
});

export const networkInterfaceSchema = z.object({
  assetId: z.string().uuid(),
  name: z.string().trim().min(1, "Interface name is required").max(100),
  type: z.enum(INTERFACE_TYPES).default("ethernet"),
  macAddress: optionalMac,
  ipAddress: optionalIp,
  vlanId: nullableUuid,
  speedMbps: optionalInt(0, 10_000_000),
  status: z.enum(INTERFACE_STATUSES).default("unknown"),
  isPhysical: z.boolean().optional().default(true),
  description: optionalText(500),
});

export const networkInterfaceUpdateSchema = networkInterfaceSchema.partial().extend({
  assetId: z.string().uuid().optional(),
  name: z.string().trim().min(1).max(100).optional(),
  type: z.enum(INTERFACE_TYPES).optional(),
  status: z.enum(INTERFACE_STATUSES).optional(),
  isPhysical: z.boolean().optional(),
});

export const vlanCreateSchema = z.object({
  vlanId: z.coerce.number().int().min(1, "VLAN ID must be between 1 and 4094").max(4094),
  name: z.string().trim().min(1, "Name is required").max(100),
  description: optionalText(500),
  environmentId: nullableUuid,
});

export const vlanUpdateSchema = vlanCreateSchema.partial();

export const subnetCreateSchema = z.object({
  cidr: z
    .string()
    .trim()
    .regex(/^(\d{1,3}\.){3}\d{1,3}\/\d{1,2}$|^[0-9a-fA-F:]+\/\d{1,3}$/, "Enter a valid CIDR block, e.g. 10.0.0.0/24"),
  name: z.string().trim().min(1, "Name is required").max(150),
  gateway: optionalIp,
  vlanId: nullableUuid,
  environmentId: nullableUuid,
  description: optionalText(500),
});

export const subnetUpdateSchema = subnetCreateSchema.partial();

export const ipAddressCreateSchema = z.object({
  address: ipv4OrIpv6,
  subnetId: nullableUuid,
  gateway: optionalIp,
  vlanId: nullableUuid,
  environmentId: nullableUuid,
  assetId: nullableUuid,
  interfaceId: nullableUuid,
  assignmentStatus: z.enum(IP_ASSIGNMENT_STATUSES).default("available"),
  hostname: optionalText(253),
  dnsName: optionalText(253),
  notes: optionalText(500),
});

export const ipAddressUpdateSchema = ipAddressCreateSchema.partial().extend({
  assignmentStatus: z.enum(IP_ASSIGNMENT_STATUSES).optional(),
});

export const ipAddressAssignSchema = z.object({
  assetId: z.string().uuid(),
  interfaceId: nullableUuid,
  hostname: optionalText(253),
  assignmentStatus: z.enum(IP_ASSIGNMENT_STATUSES).default("assigned"),
});
