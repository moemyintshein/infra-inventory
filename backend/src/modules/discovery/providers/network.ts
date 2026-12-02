import * as snmp from "net-snmp";
import type { Integration } from "@prisma/client";
import { UnprocessableError } from "../../../lib/errors";
import { fetchWithTlsPolicy } from "../../../lib/tls-fetch";
import type {
  DiscoveredHost,
  DiscoveredNetworkDevice,
  DiscoveredNetworkInterface,
  DiscoveredVlan,
  DiscoveryContext,
  DiscoveryProvider,
} from "../types";

interface NetworkConfig {
  protocol?: "snmp" | "rest" | "both";
  targets?: string[];
  port?: number;
  deviceRole?: "switch" | "router" | "firewall" | "load_balancer" | "other";
  environmentName?: string;
  locationCode?: string;
  v3?: {
    securityLevel?: "noAuthNoPriv" | "authNoPriv" | "authPriv";
    authProtocol?: "md5" | "sha";
    privProtocol?: "des" | "aes";
  };
  inventory?: unknown;
  devicesPath?: string;
  interfacesPath?: string;
  vlansPath?: string;
  ipsPath?: string;
  authMode?: "basic" | "token";
  /** Opt out of TLS certificate verification for self-signed controllers. */
  skipTlsVerify?: boolean;
}

const OIDS = {
  sysDescr: "1.3.6.1.2.1.1.1.0",
  sysObjectID: "1.3.6.1.2.1.1.2.0",
  sysName: "1.3.6.1.2.1.1.5.0",
  ifDescr: "1.3.6.1.2.1.2.2.1.2",
  ifType: "1.3.6.1.2.1.2.2.1.3",
  ifSpeed: "1.3.6.1.2.1.2.2.1.5",
  ifPhysAddress: "1.3.6.1.2.1.2.2.1.6",
  ifOperStatus: "1.3.6.1.2.1.2.2.1.8",
  ipAdEntAddr: "1.3.6.1.2.1.4.20.1.1",
  ipAdEntIfIndex: "1.3.6.1.2.1.4.20.1.2",
  vlanName: "1.3.6.1.2.1.17.7.1.4.3.1.1",
} as const;

function configOf(integration: Integration): NetworkConfig {
  return (integration.config ?? {}) as NetworkConfig;
}

function assetTypeFor(role: NetworkConfig["deviceRole"]): string {
  switch (role) {
    case "router":
      return "router";
    case "firewall":
      return "firewall";
    case "load_balancer":
      return "load_balancer";
    case "other":
      return "other";
    default:
      return "network_switch";
  }
}

function deviceRole(role: NetworkConfig["deviceRole"]): DiscoveredNetworkDevice["deviceRole"] {
  return role ?? "switch";
}

function get(session: snmp.Session, oids: string[]): Promise<snmp.Varbind[]> {
  return new Promise((resolve, reject) => {
    session.get(oids, (error, varbinds) => {
      if (error) reject(error);
      else resolve(varbinds ?? []);
    });
  });
}

function subtree(session: snmp.Session, oid: string): Promise<snmp.Varbind[]> {
  return new Promise((resolve, reject) => {
    const varbinds: snmp.Varbind[] = [];
    session.subtree(
      oid,
      20,
      (rows) => {
        varbinds.push(...rows);
      },
      (error) => {
        if (error) reject(error);
        else resolve(varbinds);
      },
    );
  });
}

function lastOidPart(oid: string): string {
  return oid.split(".").pop() ?? "";
}

function oidSuffix(oid: string, prefix: string): string {
  return oid.startsWith(prefix) ? oid.slice(prefix.length + 1) : "";
}

function mapInterfaceType(value: unknown): DiscoveredNetworkInterface["type"] {
  const type = Number(value);
  if (type === 24) return "loopback";
  if (type === 135) return "vlan";
  if (type === 161) return "bond";
  if (type === 209) return "bridge";
  if (type === 6) return "ethernet";
  return "other";
}

function mapInterfaceStatus(value: unknown): DiscoveredNetworkInterface["status"] {
  switch (Number(value)) {
    case 1:
      return "up";
    case 2:
      return "down";
    case 3:
    case 4:
    case 5:
      return "unknown";
    case 6:
    case 7:
      return "disabled";
    default:
      return "unknown";
  }
}

function normalizeMac(value: unknown): string | null {
  if (typeof value === "string") {
    const hex = Buffer.from(value, "binary").toString("hex").match(/../g);
    return hex && hex.length === 6 ? hex.join(":") : null;
  }
  if (Buffer.isBuffer(value)) {
    return value.toString("hex").match(/../g)?.join(":") ?? null;
  }
  return null;
}

function ipFromOidSuffix(suffix: string): string | null {
  const parts = suffix.split(".");
  if (parts.length !== 4) return null;
  const octets = parts.map(Number);
  return octets.every((octet) => Number.isInteger(octet) && octet >= 0 && octet <= 255) ? octets.join(".") : null;
}

function createSnmpSession(context: DiscoveryContext, target: string, config: NetworkConfig): snmp.Session {
  const port = config.port ?? 161;
  if (config.v3) {
    let keys: { authKey?: string; privKey?: string } = {};
    if (context.credential?.secret) {
      try {
        keys = JSON.parse(context.credential.secret) as { authKey?: string; privKey?: string };
      } catch {
        keys = { authKey: context.credential.secret, privKey: context.credential.secret };
      }
    }
    const user: snmp.User = {
      name: context.credential?.username ?? "discovery",
      level:
        config.v3.securityLevel === "noAuthNoPriv"
          ? snmp.SecurityLevel.noAuthNoPriv
          : config.v3.securityLevel === "authNoPriv"
            ? snmp.SecurityLevel.authNoPriv
            : snmp.SecurityLevel.authPriv,
      authProtocol: config.v3.authProtocol === "md5" ? snmp.AuthProtocols.md5 : snmp.AuthProtocols.sha,
      privProtocol: config.v3.privProtocol === "des" ? snmp.PrivProtocols.des : snmp.PrivProtocols.aes,
      authKey: keys.authKey,
      privKey: keys.privKey,
    };
    return snmp.createV3Session(target, user, { port, timeout: 5000, retries: 1 });
  }

  const community = context.credential?.secret ?? "public";
  return snmp.createSession(target, community, {
    version: snmp.Version2c,
    port,
    timeout: 5000,
    retries: 1,
  });
}

async function discoverSnmpTarget(context: DiscoveryContext, target: string, config: NetworkConfig): Promise<DiscoveredHost> {
  const session = createSnmpSession(context, target, config);
  try {
    const system = await get(session, [OIDS.sysDescr, OIDS.sysName, OIDS.sysObjectID]);
    const sysDescr = String(system[0]?.value ?? "");
    const sysName = String(system[1]?.value ?? target);

    const [ifDescr, ifType, ifSpeed, ifPhys, ifStatus, ipAddr, ipIfIndex, vlanNames] = await Promise.all([
      subtree(session, OIDS.ifDescr),
      subtree(session, OIDS.ifType),
      subtree(session, OIDS.ifSpeed),
      subtree(session, OIDS.ifPhysAddress),
      subtree(session, OIDS.ifOperStatus),
      subtree(session, OIDS.ipAdEntAddr),
      subtree(session, OIDS.ipAdEntIfIndex),
      subtree(session, OIDS.vlanName).catch(() => []),
    ]);

    const byIndex = (rows: snmp.Varbind[]) => new Map(rows.map((row) => [lastOidPart(row.oid), row.value]));
    const types = byIndex(ifType);
    const speeds = byIndex(ifSpeed);
    const macs = byIndex(ifPhys);
    const statuses = byIndex(ifStatus);
    const ipByInterface = new Map<string, string>();
    for (const row of ipIfIndex) {
      const suffix = oidSuffix(row.oid, OIDS.ipAdEntIfIndex);
      const ip = ipFromOidSuffix(suffix);
      if (ip) ipByInterface.set(String(row.value), ip);
    }

    const interfaces: DiscoveredNetworkInterface[] = ifDescr
      .map((row) => {
        const index = lastOidPart(row.oid);
        return {
          name: String(row.value ?? `if${index}`),
          type: mapInterfaceType(types.get(index)),
          macAddress: normalizeMac(macs.get(index)),
          ipAddress: ipByInterface.get(index) ?? null,
          speedMbps: Number(speeds.get(index) ?? 0) > 0 ? Math.round(Number(speeds.get(index)) / 1_000_000) : null,
          status: mapInterfaceStatus(statuses.get(index)),
          isPhysical: true,
        };
      })
      .filter((iface) => iface.name);

    const vlans: DiscoveredVlan[] = vlanNames
      .map((row) => {
        const vlanId = Number(lastOidPart(row.oid));
        return Number.isInteger(vlanId) && vlanId >= 1 && vlanId <= 4094
          ? { vlanId, name: String(row.value ?? `VLAN ${vlanId}`) }
          : null;
      })
      .filter((vlan): vlan is DiscoveredVlan => Boolean(vlan));

    const managementIp = ipAddr[0]?.value ? String(ipAddr[0].value) : target;
    const network: DiscoveredNetworkDevice = {
      hostname: sysName,
      managementIp,
      vendor: null,
      model: null,
      serialNumber: null,
      firmware: null,
      deviceRole: deviceRole(config.deviceRole),
      osVersion: sysDescr.slice(0, 100),
      environmentName: config.environmentName,
      locationCode: config.locationCode,
      description: sysDescr.slice(0, 2000),
      interfaces,
      vlans,
    };

    return {
      externalId: sysName,
      hostname: sysName,
      assetTypeSlug: assetTypeFor(config.deviceRole),
      source: "network_api",
      fields: {
        displayName: sysName,
        managementIp,
        primaryIp: managementIp,
        osVersion: sysDescr.slice(0, 150),
        environmentName: config.environmentName,
      },
      ipAddresses: interfaces
        .filter((iface) => iface.ipAddress)
        .map((iface) => ({
          address: iface.ipAddress!,
          hostname: sysName,
          interfaceName: iface.name,
        })),
      network,
    };
  } finally {
    session.close();
  }
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

function normalizeRestDevice(value: unknown, config: NetworkConfig): DiscoveredHost | null {
  const row = record(value);
  const hostname = text(row.hostname ?? row.name ?? row.sysName);
  if (!hostname) return null;

  const interfaces: DiscoveredNetworkInterface[] = Array.isArray(row.interfaces)
    ? row.interfaces.map((item) => {
        const iface = record(item);
        return {
          name: String(iface.name ?? iface.ifName ?? ""),
          type: "ethernet",
          macAddress: text(iface.macAddress ?? iface.mac),
          ipAddress: text(iface.ipAddress ?? iface.ip),
          vlanId: typeof iface.vlanId === "number" ? iface.vlanId : null,
          speedMbps: typeof iface.speedMbps === "number" ? iface.speedMbps : null,
          status: (iface.status as DiscoveredNetworkInterface["status"]) ?? "unknown",
          isPhysical: true,
        };
      })
    : [];

  const vlans: DiscoveredVlan[] = Array.isArray(row.vlans)
    ? row.vlans.map((item) => {
        const vlan = record(item);
        return { vlanId: Number(vlan.vlanId ?? vlan.id), name: String(vlan.name ?? `VLAN ${vlan.vlanId ?? vlan.id}`) };
      })
    : [];

  const managementIp = text(row.managementIp ?? row.mgmtIp ?? row.ipAddress);
  return {
    externalId: text(row.externalId ?? row.serialNumber) ?? hostname,
    hostname,
    assetTypeSlug: assetTypeFor(config.deviceRole),
    source: "network_api",
    fields: {
      displayName: hostname,
      managementIp,
      primaryIp: managementIp,
      manufacturer: text(row.vendor),
      model: text(row.model),
      serialNumber: text(row.serialNumber),
      osVersion: text(row.osVersion ?? row.firmware),
      environmentName: config.environmentName,
    },
    ipAddresses: interfaces
      .filter((iface) => iface.ipAddress)
      .map((iface) => ({ address: iface.ipAddress!, hostname, interfaceName: iface.name })),
    network: {
      hostname,
      managementIp,
      vendor: text(row.vendor),
      model: text(row.model),
      serialNumber: text(row.serialNumber),
      firmware: text(row.firmware),
      deviceRole: deviceRole(config.deviceRole),
      osVersion: text(row.osVersion),
      environmentName: config.environmentName,
      locationCode: config.locationCode,
      description: text(row.description),
      interfaces,
      vlans,
    },
  };
}

export const networkProvider: DiscoveryProvider = {
  type: "network",

  validate(integration) {
    const config = configOf(integration);
    if (config.inventory !== undefined) return;
    if (config.protocol === "rest") {
      if (!integration.endpoint && !config.devicesPath) {
        throw new UnprocessableError("REST network discovery requires an endpoint or config.devicesPath");
      }
      return;
    }
    if (!config.targets || config.targets.length === 0) {
      throw new UnprocessableError("SNMP network discovery requires config.targets");
    }
  },

  async discover(context) {
    const integration = context.integration;
    const config = configOf(integration);
    const protocol = config.protocol ?? "snmp";
    const records: DiscoveredHost[] = [];

    if (protocol === "snmp" || protocol === "both") {
      for (const target of config.targets ?? []) {
        records.push(await discoverSnmpTarget(context, target, config));
      }
    }

    if (protocol === "rest" || protocol === "both" || config.inventory !== undefined) {
      const base = (integration.endpoint ?? "").replace(/\/+$/, "");
      const headers: Record<string, string> = { accept: "application/json", "content-type": "application/json" };
      if (context.credential) {
        headers.authorization =
          config.authMode === "token"
            ? `Bearer ${context.credential.secret}`
            : `Basic ${Buffer.from(`${context.credential.username ?? ""}:${context.credential.secret}`).toString("base64")}`;
      }

      let document: unknown = config.inventory;
      if (document === undefined) {
        const path = config.devicesPath ?? "/api/devices";
        const response = await fetchWithTlsPolicy(`${base}${path}`, {
          headers,
          signal: AbortSignal.any([context.signal, AbortSignal.timeout(60_000)]),
          redirect: "manual",
        }, config.skipTlsVerify === true);
        if (!response.ok) throw new Error(`Network REST request failed (HTTP ${response.status})`);
        document = await response.json();
      }

      const devices = Array.isArray(document)
        ? document
        : Array.isArray(record(document).devices)
          ? (record(document).devices as unknown[])
          : [document];
      for (const device of devices) {
        const normalized = normalizeRestDevice(device, config);
        if (normalized) records.push(normalized);
      }
    }

    return records;
  },
};
