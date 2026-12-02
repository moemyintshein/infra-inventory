import { z } from "zod";
import { ASSET_SOURCES, LISTENING_STATUSES, PORT_PROTOCOLS, RUNNING_STATUSES, SERVICE_STARTUP_TYPES } from "../enums";
import { optionalInt, optionalText } from "../fields";

export const serviceCreateSchema = z.object({
  name: z.string().trim().min(1, "Service name is required").max(150),
  displayName: optionalText(200),
  serviceType: optionalText(100),
  vendor: optionalText(100),
  version: optionalText(100),
  description: optionalText(1000),
});

export const serviceUpdateSchema = serviceCreateSchema.partial();

export const assetServiceCreateSchema = z.object({
  assetId: z.string().uuid(),
  serviceId: z.string().uuid(),
  startupType: z.enum(SERVICE_STARTUP_TYPES).default("unknown"),
  runningStatus: z.enum(RUNNING_STATUSES).default("unknown"),
  processName: optionalText(200),
  version: optionalText(100),
  source: z.enum(ASSET_SOURCES).default("manual"),
});

export const assetServiceUpdateSchema = assetServiceCreateSchema.partial().omit({ assetId: true, serviceId: true }).extend({
  startupType: z.enum(SERVICE_STARTUP_TYPES).optional(),
  runningStatus: z.enum(RUNNING_STATUSES).optional(),
  source: z.enum(ASSET_SOURCES).optional(),
});

export const portCreateSchema = z.object({
  assetId: z.string().uuid("Select an asset"),
  portNumber: z.coerce.number().int().min(1, "Port must be between 1 and 65535").max(65535),
  protocol: z.enum(PORT_PROTOCOLS).default("tcp"),
  listeningStatus: z.enum(LISTENING_STATUSES).default("unknown"),
  processName: optionalText(200),
  serviceName: optionalText(150),
  bindAddress: z.preprocess((v) => (v === "" || v === null ? "0.0.0.0" : v), z.string().trim().max(100).default("0.0.0.0")),
  description: optionalText(500),
  source: z.enum(ASSET_SOURCES).default("manual"),
  isFirewallRule: z.boolean().optional().default(false),
});

export const portUpdateSchema = portCreateSchema.partial().extend({
  assetId: z.string().uuid().optional(),
  portNumber: optionalInt(1, 65535),
  protocol: z.enum(PORT_PROTOCOLS).optional(),
  listeningStatus: z.enum(LISTENING_STATUSES).optional(),
  source: z.enum(ASSET_SOURCES).optional(),
  isFirewallRule: z.boolean().optional(),
});

export const portSearchFilters = ["portNumber", "protocol", "serviceName", "runningOn", "source"] as const;
