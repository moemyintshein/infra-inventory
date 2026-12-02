import { z } from "zod";
import { HEALTH_STATUSES, STORAGE_ADAPTERS } from "../enums";
import { nullableUuid, optionalInt, optionalIp, optionalText, optionalTextLong } from "../fields";

export const storageSystemCreateSchema = z.object({
  assetId: nullableUuid,
  name: z.string().trim().min(1, "Name is required").max(200),
  vendor: z.string().trim().min(1, "Vendor is required").max(100),
  model: optionalText(150),
  serialNumber: optionalText(150),
  managementIp: optionalIp,
  firmwareVersion: optionalText(100),
  environmentId: nullableUuid,
  locationId: nullableUuid,
  totalBytes: optionalInt(0, Number.MAX_SAFE_INTEGER),
  usedBytes: optionalInt(0, Number.MAX_SAFE_INTEGER),
  freeBytes: optionalInt(0, Number.MAX_SAFE_INTEGER),
  physicalTotalBytes: optionalInt(0, Number.MAX_SAFE_INTEGER),
  physicalUsedBytes: optionalInt(0, Number.MAX_SAFE_INTEGER),
  healthStatus: z.enum(HEALTH_STATUSES).default("unknown"),
  adapter: z.enum(STORAGE_ADAPTERS).default("other"),
  description: optionalTextLong(2000),
});

export const storageSystemUpdateSchema = storageSystemCreateSchema.partial().extend({
  name: z.string().trim().min(1).max(200).optional(),
  vendor: z.string().trim().min(1).max(100).optional(),
  healthStatus: z.enum(HEALTH_STATUSES).optional(),
  adapter: z.enum(STORAGE_ADAPTERS).optional(),
});

export const storagePoolCreateSchema = z.object({
  storageSystemId: z.string().uuid(),
  name: z.string().trim().min(1).max(200),
  poolType: optionalText(100),
  totalBytes: optionalInt(0, Number.MAX_SAFE_INTEGER),
  usedBytes: optionalInt(0, Number.MAX_SAFE_INTEGER),
  freeBytes: optionalInt(0, Number.MAX_SAFE_INTEGER),
  healthStatus: z.enum(HEALTH_STATUSES).default("unknown"),
  externalId: optionalText(200),
});

export const storagePoolUpdateSchema = storagePoolCreateSchema.partial().extend({
  healthStatus: z.enum(HEALTH_STATUSES).optional(),
});

export const storageVolumeCreateSchema = z.object({
  storageSystemId: z.string().uuid(),
  storagePoolId: nullableUuid,
  name: z.string().trim().min(1).max(200),
  volumeId: optionalText(200),
  capacityBytes: optionalInt(0, Number.MAX_SAFE_INTEGER),
  usedBytes: optionalInt(0, Number.MAX_SAFE_INTEGER),
  lunId: optionalText(50),
  provisioningType: optionalText(50),
  hostMappingStatus: optionalText(50),
  externalId: optionalText(200),
});

export const storageVolumeUpdateSchema = storageVolumeCreateSchema.partial();

export const storageHostMappingSchema = z.object({
  volumeId: z.string().uuid(),
  hostName: z.string().trim().min(1).max(200),
  hostId: optionalText(100),
  protocol: optionalText(50),
  lunId: optionalText(50),
});
