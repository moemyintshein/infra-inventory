import { z } from "zod";
import { ASSET_SOURCES, ASSET_STATUSES } from "../enums";
import {
  nullableUuid,
  optionalBoolean,
  optionalDate,
  optionalEmail,
  optionalInt,
  optionalIp,
  optionalNumber,
  optionalText,
  optionalTextLong,
  optionalUuid,
} from "../fields";

export const serverDetailSchema = z.object({
  formFactor: optionalText(100),
  cpuSockets: optionalInt(0, 64),
  cpuThreads: optionalInt(0, 4096),
  raidController: optionalText(200),
  biosVersion: optionalText(100),
  iloType: optionalText(50),
  iloIp: optionalIp,
  powerState: optionalText(50),
});

export const assetCreateSchema = z.object({
  assetTag: optionalText(100),
  hostname: z.string().trim().min(1, "Hostname is required").max(253),
  displayName: optionalText(200),
  assetTypeId: z.string().uuid("Select an asset type"),
  manufacturer: optionalText(150),
  model: optionalText(150),
  serialNumber: optionalText(150),
  managementIp: optionalIp,
  primaryIp: optionalIp,
  operatingSystemId: nullableUuid,
  osVersion: optionalText(150),
  cpuModel: optionalText(200),
  cpuCores: optionalInt(0, 4096),
  memoryMb: optionalInt(0, 100_000_000),
  diskBytes: optionalInt(0, Number.MAX_SAFE_INTEGER),
  environmentId: nullableUuid,
  locationId: nullableUuid,
  datacenter: optionalText(150),
  rackId: nullableUuid,
  rackUnit: optionalText(50),
  ownerName: optionalText(150),
  ownerEmail: optionalEmail,
  ownerPhone: optionalText(50),
  businessApplication: optionalText(200),
  assetCode: optionalText(100),
  assetCategory: optionalText(100),
  purchaseDate: optionalDate,
  purchasePrice: optionalNumber(0, 1_000_000_000_000),
  currency: optionalText(3),
  purchaseOrder: optionalText(100),
  vendor: optionalText(150),
  costCenter: optionalText(100),
  warrantyStart: optionalDate,
  warrantyEnd: optionalDate,
  supportContract: optionalText(200),
  supportExpiry: optionalDate,
  licenseType: optionalText(100),
  licenseExpiry: optionalDate,
  endOfLife: optionalDate,
  description: optionalTextLong(4000),
  status: z.enum(ASSET_STATUSES).default("active"),
  source: z.enum(ASSET_SOURCES).default("manual"),
  lastDiscoveredAt: z.preprocess(
    (v) => (v === "" || v === null ? undefined : v),
    z.coerce.date().optional(),
  ),
  serverDetail: serverDetailSchema.optional(),
});

export const assetUpdateSchema = assetCreateSchema.partial().extend({
  hostname: z.string().trim().min(1, "Hostname is required").max(253).optional(),
  assetTypeId: z.string().uuid().optional(),
  // `.partial()` alone keeps `.default()` values, which would silently reset
  // these fields on every PATCH.
  status: z.enum(ASSET_STATUSES).optional(),
  source: z.enum(ASSET_SOURCES).optional(),
});

export type AssetCreateInput = z.infer<typeof assetCreateSchema>;
export type AssetUpdateInput = z.infer<typeof assetUpdateSchema>;

export const assetQuickUpdateSchema = z.object({
  status: z.enum(ASSET_STATUSES).optional(),
  environmentId: nullableUuid,
  locationId: nullableUuid,
  ownerName: optionalText(150),
  ownerEmail: optionalEmail,
  description: optionalTextLong(4000),
});

export const assetArchiveSchema = z.object({
  reason: optionalText(500),
});

export const assetBulkUpdateSchema = z.object({
  ids: z.array(z.string().uuid()).min(1).max(500),
  patch: z.object({
    status: z.enum(ASSET_STATUSES).optional(),
    environmentId: nullableUuid,
    locationId: nullableUuid,
    ownerName: optionalText(150),
    ownerEmail: optionalEmail,
  }),
});

export const assetQueryFilters = [
  "assetTypeId",
  "environmentId",
  "locationId",
  "rackId",
  "status",
  "source",
  "owner",
  "archived",
] as const;

export { optionalBoolean, optionalUuid };
