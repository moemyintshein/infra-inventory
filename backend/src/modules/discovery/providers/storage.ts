import type { Integration, IntegrationType } from "@prisma/client";
import { UnprocessableError } from "../../../lib/errors";
import { fetchWithRedirects, shouldSkipTlsVerify } from "../../../lib/tls-fetch";
import { apiBaseUrl } from "../../../lib/url";
import type {
  DiscoveredHost,
  DiscoveredStoragePool,
  DiscoveredStorageSystem,
  DiscoveredStorageVolume,
  DiscoveryContext,
  DiscoveryProvider,
} from "../types";

interface StoragePaths {
  systems: string;
  pools?: string;
  volumes?: string;
}

interface StorageConfig {
  vendor?: string;
  adapter?: "powerstore" | "unity" | "powerprotect" | "generic_san" | "nas" | "other";
  authMode?: "basic" | "token";
  inventory?: unknown;
  inventoryPath?: string;
  paths?: Partial<StoragePaths>;
  environmentName?: string;
  locationCode?: string;
  /** Opt out of TLS certificate verification for self-signed storage arrays. */
  skipTlsVerify?: boolean;
}

const PRESETS: Record<"storage_powerstore" | "storage_unity" | "storage_powerprotect", { vendor: string; adapter: "powerstore" | "unity" | "powerprotect"; paths: StoragePaths }> = {
  storage_powerstore: {
    vendor: "Dell",
    adapter: "powerstore",
    paths: {
      // Restricted monitoring accounts commonly have read access to appliance
      // and volume resources but not to /storage_systems or /pool. Appliance
      // supplies model and service tag; capacity is derived from volumes.
      systems: "/api/rest/appliance?select=*",
      pools: "/api/rest/pool?select=*",
      volumes: "/api/rest/volume?select=id,name,size,logical_used",
    },
  },
  storage_unity: {
    vendor: "Dell",
    adapter: "unity",
    paths: {
      systems: "/api/types/basicSystemInfo/instances",
      pools: "/api/types/pool/instances?fields=id,name,sizeTotal,sizeUsed,sizeFree",
      volumes: "/api/types/storageResource/instances?fields=id,name,sizeTotal,sizeUsed",
    },
  },
  storage_powerprotect: {
    vendor: "Dell",
    adapter: "powerprotect",
    paths: {
      systems: "/api/v1/dd-systems",
      pools: "/api/v1/storage-units",
      volumes: "/api/v1/storage-units",
    },
  },
};

type StorageIntegrationType = keyof typeof PRESETS;

function configOf(integration: Integration): StorageConfig {
  return (integration.config ?? {}) as StorageConfig;
}

function requestSignal(context: DiscoveryContext): AbortSignal {
  return AbortSignal.any([context.signal, AbortSignal.timeout(60_000)]);
}

function headersOf(
  context: DiscoveryContext,
  config: StorageConfig,
  adapter: StorageConfig["adapter"],
): Record<string, string> {
  const headers: Record<string, string> = { accept: "application/json", "content-type": "application/json" };
  if (adapter === "unity") headers["X-EMC-REST-CLIENT"] = "true";
  if (!context.credential) return headers;
  if ((config.authMode ?? "basic") === "token") {
    if (adapter === "powerstore") headers["DELL-EMC-TOKEN"] = context.credential.secret;
    else headers.authorization = `Bearer ${context.credential.secret}`;
  } else if (context.credential.username) {
    headers.authorization = `Basic ${Buffer.from(`${context.credential.username}:${context.credential.secret}`).toString("base64")}`;
  }
  return headers;
}

async function fetchJson<T>(context: DiscoveryContext, url: string, headers: Record<string, string>): Promise<T> {
  const response = await fetchWithRedirects(url, {
    method: "GET",
    headers,
    signal: requestSignal(context),
  }, { skipTlsVerify: shouldSkipTlsVerify(context.integration.config) });
  if (response.status === 401 || response.status === 403) {
    throw new Error(
      `Storage API access denied (HTTP ${response.status}) at ${url}. Check that the account has REST API / Storage Admin privileges.`,
    );
  }
  if (response.status >= 300 && response.status < 400) {
    const location = response.headers.get("location");
    const hint =
      context.integration.type === "storage_unity"
        ? "Unity redirected the request to its CAS/Unisphere login. Verify the Unity username/password and that REST API basic authentication is enabled for that account."
        : "Check the endpoint base URL and that REST authentication is enabled for this array.";
    throw new Error(`Storage API redirected (HTTP ${response.status})${location ? ` to ${location}` : ""}. ${hint}`);
  }
  if (!response.ok) throw new Error(`Storage API request failed (HTTP ${response.status}) at ${url}`);
  return (await response.json()) as T;
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

/**
 * Unity collections are wrapped as `{ entries: [{ content: {...} }] }` rather
 * than plain arrays. Unwrap those shapes while leaving native arrays alone.
 */
function rowsFrom(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  const wrapper = record(value);
  if (Array.isArray(wrapper.entries)) {
    return wrapper.entries.map((entry) => record(entry).content ?? entry);
  }
  return [value];
}

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

function num(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) return Number(value);
  return null;
}

function pick(source: Record<string, unknown>, ...keys: string[]): unknown {
  for (const key of keys) {
    if (source[key] !== undefined && source[key] !== null) return source[key];
  }
  return undefined;
}

function pickText(source: Record<string, unknown>, ...keys: string[]): string | null {
  return text(pick(source, ...keys));
}

function pickNumber(source: Record<string, unknown>, ...keys: string[]): number | null {
  return num(pick(source, ...keys));
}

function health(value: unknown): "unknown" | "healthy" | "warning" | "critical" {
  const normalized = String(value ?? "").toLowerCase();
  if (["ok", "healthy", "normal", "good", "configured", "ready", "available"].includes(normalized)) return "healthy";
  if (["warning", "degraded", "minor", "initializing"].includes(normalized)) return "warning";
  if (["critical", "failed", "error", "major", "offline"].includes(normalized)) return "critical";
  return "unknown";
}

function normalizePool(value: unknown): DiscoveredStoragePool | null {
  const row = record(value);
  const name = pickText(row, "name", "id", "poolName");
  if (!name) return null;
  return {
    externalId: pickText(row, "id", "uuid", "externalId"),
    name,
    poolType: pickText(row, "type", "poolType"),
    totalBytes: pickNumber(row, "totalBytes", "total_bytes", "capacity", "total_size", "totalSize", "sizeTotal"),
    usedBytes: pickNumber(row, "usedBytes", "used_bytes", "used", "used_size", "usedSize", "sizeUsed"),
    freeBytes: pickNumber(row, "freeBytes", "free_bytes", "free", "free_size", "freeSize", "available", "sizeFree"),
    healthStatus: health(pick(row, "health", "healthStatus", "status")),
  };
}

function normalizeVolume(value: unknown): DiscoveredStorageVolume | null {
  const row = record(value);
  const name = pickText(row, "name", "id", "volumeName", "storageUnit");
  if (!name) return null;
  return {
    externalId: pickText(row, "id", "uuid", "externalId"),
    name,
    poolName: pickText(row, "poolName", "pool", "pool_name"),
    capacityBytes: pickNumber(row, "capacityBytes", "capacity_bytes", "capacity", "size", "sizeBytes", "sizeTotal", "size_total"),
    usedBytes: pickNumber(row, "usedBytes", "used_bytes", "used", "usedBytes", "logical_used", "logicalUsed", "sizeUsed", "size_used"),
    lunId: pickText(row, "lunId", "lun_id", "lun"),
    provisioningType: pickText(row, "provisioningType", "provisioning_type", "provisioning"),
    hostMappingStatus: pickText(row, "hostMappingStatus", "mappingStatus", "mapped"),
  };
}

function normalizeSystem(value: unknown, config: StorageConfig, preset: (typeof PRESETS)[StorageType]): DiscoveredStorageSystem | null {
  const row = record(value);
  const name = pickText(row, "name", "systemName", "id", "serialNumber", "serial_number");
  if (!name) return null;
  const externalIdCandidate = pickText(row, "service_tag", "serviceTag", "global_id", "id", "uuid", "externalId");

  const nestedPools = Array.isArray(row.pools) ? row.pools.map(normalizePool).filter((pool): pool is DiscoveredStoragePool => Boolean(pool)) : [];
  const nestedVolumes = Array.isArray(row.volumes) ? row.volumes.map(normalizeVolume).filter((volume): volume is DiscoveredStorageVolume => Boolean(volume)) : [];

  return {
    externalId: externalIdCandidate && externalIdCandidate !== "0" ? externalIdCandidate : name,
    name,
    vendor: pickText(row, "vendor", "manufacturer") ?? config.vendor ?? preset.vendor,
    model: pickText(row, "model", "productModel"),
    serialNumber: pickText(row, "service_tag", "serviceTag", "serialNumber", "serial_number", "serial"),
    managementIp: pickText(row, "management_address", "managementIp", "management_ip", "mgmtIp", "mgmt_ip", "ipAddress"),
    firmwareVersion: pickText(row, "firmwareVersion", "firmware_version", "firmware", "version", "softwareVersion", "softwareFullVersion"),
    environmentName: config.environmentName,
    locationCode: config.locationCode,
    totalBytes: pickNumber(row, "totalBytes", "total_bytes", "totalCapacity", "capacity", "total_size", "sizeTotal"),
    usedBytes: pickNumber(row, "usedBytes", "used_bytes", "usedCapacity", "used", "used_size", "sizeUsed"),
    freeBytes: pickNumber(row, "freeBytes", "free_bytes", "freeCapacity", "free", "available", "sizeFree"),
    physicalTotalBytes: pickNumber(row, "physicalTotalBytes", "physical_total_bytes", "physicalCapacity"),
    physicalUsedBytes: pickNumber(row, "physicalUsedBytes", "physical_used_bytes", "physicalUsed"),
    healthStatus: health(pick(row, "health", "healthStatus", "status", "state")),
    adapter: config.adapter ?? preset.adapter,
    description: pickText(row, "description"),
    pools: nestedPools,
    volumes: nestedVolumes,
  };
}

type StorageType = StorageIntegrationType;

function slug(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9.-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 200) || "storage-system";
}

async function inventoryFromConfig(context: DiscoveryContext, config: StorageConfig): Promise<unknown> {
  if (config.inventory !== undefined) return config.inventory;
  if (config.inventoryPath) {
    const base = apiBaseUrl(context.integration.endpoint ?? "");
    if (!base) throw new UnprocessableError("Storage integrations require an endpoint when inventoryPath is used");
    return fetchJson<unknown>(
      context,
      `${base}${config.inventoryPath}`,
      headersOf(context, config, config.adapter),
    );
  }
  return null;
}

export function createStorageProvider(type: StorageIntegrationType): DiscoveryProvider {
  const preset = PRESETS[type];

  return {
    type: type as IntegrationType,

    validate(integration) {
      const config = configOf(integration);
      if (!integration.endpoint && config.inventory === undefined) {
        throw new UnprocessableError("Storage integrations require an endpoint or a config.inventory document");
      }
    },

    async discover(context) {
      const integration = context.integration;
      const config = configOf(integration);
      const headers = headersOf(context, config, config.adapter ?? preset.adapter);
      const base = apiBaseUrl(integration.endpoint ?? "");
      const paths = { ...preset.paths, ...(config.paths ?? {}) };

      const embedded = await inventoryFromConfig(context, config);
      let systems: unknown[] = [];
      let pools: unknown[] = [];
      let volumes: unknown[] = [];

      if (embedded && typeof embedded === "object" && !Array.isArray(embedded)) {
        const document = embedded as { systems?: unknown[]; pools?: unknown[]; volumes?: unknown[] };
        systems = Array.isArray(document.systems) ? document.systems : [];
        pools = Array.isArray(document.pools) ? document.pools : [];
        volumes = Array.isArray(document.volumes) ? document.volumes : [];
      } else if (Array.isArray(embedded)) {
        systems = embedded;
      } else {
        if (!base) throw new UnprocessableError("Storage integrations require an endpoint");
        const [systemsResponse, poolsResponse, volumesResponse] = await Promise.all([
          fetchJson<unknown>(context, `${base}${paths.systems}`, headers),
          paths.pools ? fetchJson<unknown>(context, `${base}${paths.pools}`, headers).catch(() => []) : Promise.resolve([]),
          paths.volumes ? fetchJson<unknown>(context, `${base}${paths.volumes}`, headers).catch(() => []) : Promise.resolve([]),
        ]);
        systems = rowsFrom(systemsResponse);
        pools = rowsFrom(poolsResponse);
        volumes = rowsFrom(volumesResponse);
      }

      return systems
        .map((system) => {
          const normalized = normalizeSystem(system, config, preset);
          if (!normalized) return null;

          if (!normalized.managementIp) {
            try {
              normalized.managementIp = new URL(base).hostname;
            } catch {
              // Keep the existing fallback when the endpoint is not a URL.
            }
          }

          const matchesSystem = (row: unknown) => {
            const value = record(row);
            const reference = pickText(value, "systemId", "storageSystemId", "systemName", "storageSystem", "system");
            if (!reference) return systems.length === 1;
            return [normalized.externalId, normalized.name, normalized.managementIp].filter(Boolean).includes(reference);
          };

          if (normalized.pools?.length === 0 && pools.length > 0) {
            normalized.pools = pools
              .filter(matchesSystem)
              .map(normalizePool)
              .filter((pool): pool is DiscoveredStoragePool => Boolean(pool));
          }

          // Pool totals are the best capacity source when the account can read
          // them (for example Unity). PowerStore's restricted account cannot,
          // so volumes are used as the fallback below.
          if (normalized.pools?.length) {
            const total = normalized.pools.reduce((sum, pool) => sum + (pool.totalBytes ?? 0), 0);
            const used = normalized.pools.reduce((sum, pool) => sum + (pool.usedBytes ?? 0), 0);
            const free = normalized.pools.reduce((sum, pool) => sum + (pool.freeBytes ?? 0), 0);
            if (total > 0) {
              normalized.totalBytes = total;
              normalized.usedBytes = used;
              normalized.freeBytes = free || Math.max(0, total - used);
            }
          }

          if (normalized.volumes?.length === 0 && volumes.length > 0) {
            normalized.volumes = volumes
              .filter(matchesSystem)
              .map(normalizeVolume)
              .filter((volume): volume is DiscoveredStorageVolume => Boolean(volume));
          }

          // Some restricted PowerStore accounts cannot read pool/capacity
          // objects. Derive system capacity from the visible volumes so the
          // inventory is still useful.
          if ((!normalized.totalBytes || normalized.totalBytes <= 0) && normalized.volumes?.length) {
            const total = normalized.volumes.reduce((sum, volume) => sum + (volume.capacityBytes ?? 0), 0);
            const used = normalized.volumes.reduce((sum, volume) => sum + (volume.usedBytes ?? 0), 0);
            if (total > 0) {
              normalized.totalBytes = total;
              normalized.usedBytes = used;
              normalized.freeBytes = Math.max(0, total - used);
            }
          }

          const hostname = normalized.managementIp ?? slug(normalized.name);
          const recordOut: DiscoveredHost = {
            externalId: normalized.externalId ?? normalized.serialNumber ?? normalized.name,
            hostname,
            assetTypeSlug: "storage_system",
            source: "storage_api",
            fields: {
              displayName: normalized.name,
              manufacturer: normalized.vendor,
              model: normalized.model ?? null,
              serialNumber: normalized.serialNumber ?? null,
              managementIp: normalized.managementIp ?? null,
              primaryIp: normalized.managementIp ?? null,
              environmentName: normalized.environmentName ?? null,
              description: normalized.description ?? null,
            },
            storage: normalized,
          };
          return recordOut;
        })
        .filter((host): host is DiscoveredHost => Boolean(host));
    },
  };
}

export const powerStoreProvider = createStorageProvider("storage_powerstore");
export const unityProvider = createStorageProvider("storage_unity");
export const powerProtectProvider = createStorageProvider("storage_powerprotect");
