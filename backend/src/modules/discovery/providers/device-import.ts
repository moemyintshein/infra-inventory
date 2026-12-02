import type { Integration } from "@prisma/client";
import { UnprocessableError } from "../../../lib/errors";
import type { DiscoveredHost, DiscoveryProvider } from "../types";

interface DeviceImportConfig {
  hosts?: Array<Record<string, unknown> & { hostname?: unknown }>;
}

function readHosts(integration: Integration): Array<Record<string, unknown> & { hostname: string }> {
  const config = (integration.config ?? {}) as DeviceImportConfig;
  if (!Array.isArray(config.hosts) || config.hosts.length === 0) {
    throw new UnprocessableError("device_import integrations require a non-empty config.hosts array");
  }

  return config.hosts.map((host, index) => {
    if (!host || typeof host !== "object" || typeof host.hostname !== "string" || host.hostname.trim() === "") {
      throw new UnprocessableError(`config.hosts[${index}] must be an object with a non-empty hostname`);
    }
    return { ...host, hostname: host.hostname.trim() };
  });
}

function asFields(value: unknown): DiscoveredHost["fields"] {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as DiscoveredHost["fields"]) : {};
}

/**
 * A deterministic bridge provider that reads normalised host records from the
 * integration config. It is useful for validating the discovery pipeline and
 * for environments that already export JSON from an external inventory tool.
 */
export const deviceImportProvider: DiscoveryProvider = {
  type: "device_import",

  validate(integration) {
    readHosts(integration);
  },

  async discover(context) {
    const hosts = readHosts(context.integration);
    return hosts.map((host) => {
      const externalId =
        typeof host.externalId === "string" && host.externalId.trim() !== ""
          ? host.externalId.trim()
          : (host.hostname as string);
      const vmware = host.vmware as DiscoveredHost["vmware"];
      const datastoreOnly = Boolean(vmware?.datastore) && host.assetTypeSlug === undefined;

      return {
        externalId,
        hostname: host.hostname as string,
        assetTypeSlug: datastoreOnly
          ? undefined
          : typeof host.assetTypeSlug === "string" && host.assetTypeSlug.trim() !== ""
            ? host.assetTypeSlug.trim()
            : "physical_server",
        source: "import",
        fields: asFields(host.fields),
        operatingSystem: host.operatingSystem as DiscoveredHost["operatingSystem"],
        serverDetail: host.serverDetail as DiscoveredHost["serverDetail"],
        interfaces: host.interfaces as DiscoveredHost["interfaces"],
        ipAddresses: host.ipAddresses as DiscoveredHost["ipAddresses"],
        services: host.services as DiscoveredHost["services"],
        ports: host.ports as DiscoveredHost["ports"],
        vmware,
        storage: host.storage as DiscoveredHost["storage"],
        network: host.network as DiscoveredHost["network"],
      } as DiscoveredHost;
    });
  },
};
