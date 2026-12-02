import type { Integration } from "@prisma/client";
import { UnprocessableError } from "../../../lib/errors";
import { fetchWithTlsPolicy, shouldSkipTlsVerify } from "../../../lib/tls-fetch";
import type {
  DiscoveredCluster,
  DiscoveredDatacenter,
  DiscoveredHost,
  DiscoveredVmwareManager,
  DiscoveryContext,
  DiscoveryProvider,
} from "../types";
import { openSoapSession, retrieveHostHardware, type HostHardware, type SoapSession } from "./vmware-vim";

interface VmwareConfig {
  environmentName?: string;
  includeDatastores?: boolean;
  includeGuestIdentity?: boolean;
  includeGuestDiskUsage?: boolean;
  fetchVmDetails?: boolean;
  /** Default true; reads ESXi CPU, memory and firmware totals from the vim (SOAP) API. */
  fetchHostHardware?: boolean;
  /** Opt out of TLS certificate verification for self-signed vCenter endpoints. */
  skipTlsVerify?: boolean;
}

interface VmwareSummary {
  datacenter?: string;
  cluster?: string;
  host?: string;
  vm?: string;
  datastore?: string;
  name: string;
  type?: string;
  connection_state?: string;
  power_state?: string;
  cpu_count?: number;
  memory_size_MiB?: number;
  capacity?: number;
  free_space?: number;
  version?: string;
  build?: string | number;
}

interface VmwareVmDetail extends VmwareSummary {
  instance_uuid?: string;
  bios_uuid?: string;
  guest_OS?: string;
  guest_os?: string;
  guest?: { guest_OS?: string; guest_os?: string };
  datastores?: string[];
  disks?: Record<string, VmwareDisk> | VmwareDisk[];
}

interface VmwareDisk {
  capacity?: number | string;
  used?: number | string;
  free_space?: number | string;
}

interface VmwareGuestDisk {
  capacity?: number | string;
  free_space?: number | string;
  used?: number | string;
}

function normalizeDisks(value: unknown): VmwareDisk[] {
  if (!value) return [];
  const unwrap = (disk: unknown): VmwareDisk | null => {
    if (!disk || typeof disk !== "object") return null;
    const record = disk as Record<string, unknown>;
    if (record.value && typeof record.value === "object") return record.value as VmwareDisk;
    return record as VmwareDisk;
  };
  if (Array.isArray(value)) return value.map(unwrap).filter((disk): disk is VmwareDisk => Boolean(disk));
  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    if ("capacity" in record || "used" in record || "free_space" in record || "value" in record) {
      const single = unwrap(record);
      return single ? [single] : [];
    }
    return Object.values(record)
      .map(unwrap)
      .filter((disk): disk is VmwareDisk => Boolean(disk));
  }
  return [];
}

function sumBytes(values: Array<number | string | undefined>): number | null {
  let total = 0;
  let seen = false;
  for (const value of values) {
    const parsed = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : NaN;
    if (Number.isFinite(parsed) && parsed > 0) {
      total += parsed;
      seen = true;
    }
  }
  return seen ? total : null;
}

async function fetchVmDiskUsage(
  context: DiscoveryContext,
  base: string,
  vmId: string,
  detail: VmwareVmDetail,
  headers: Record<string, string>,
  config: VmwareConfig,
): Promise<{ provisionedBytes: number | null; usedBytes: number | null }> {
  let disks = normalizeDisks(detail.disks);
  if (disks.length === 0) {
    const fallback = await tryGetJson<Record<string, VmwareDisk> | VmwareDisk[]>(
      context,
      base,
      `/api/vcenter/vm/${vmId}/hardware/disk`,
      headers,
    );
    disks = normalizeDisks(fallback);
  }

  const provisionedBytes = sumBytes(disks.map((disk) => disk.capacity));
  let usedBytes = sumBytes(disks.map((disk) => disk.used));

  if (!usedBytes && config.includeGuestDiskUsage !== false && config.includeGuestIdentity !== false) {
    const guestDisks = await tryGetJson<Record<string, VmwareGuestDisk> | VmwareGuestDisk[]>(
      context,
      base,
      `/api/vcenter/vm/${vmId}/guest/disk`,
      headers,
    );
    const rows = normalizeDisks(guestDisks) as VmwareGuestDisk[];
    usedBytes = sumBytes(rows.map((disk) => (disk.used !== undefined ? disk.used : disk.capacity !== undefined && disk.free_space !== undefined ? Number(disk.capacity) - Number(disk.free_space) : undefined)));
  }

  return { provisionedBytes, usedBytes };
}

interface VmwareGuestIdentity {
  name?: string;
  full_name?: string;
  host_name?: string;
  ip_address?: string;
  guest_OS?: string;
  guest_os?: string;
}

function configOf(integration: Integration): VmwareConfig {
  return (integration.config ?? {}) as VmwareConfig;
}

function requestSignal(context: DiscoveryContext, timeoutMs = 60_000): AbortSignal {
  return AbortSignal.any([context.signal, AbortSignal.timeout(timeoutMs)]);
}

function authHeaders(credential: DiscoveryContext["credential"]): Record<string, string> {
  const headers: Record<string, string> = { accept: "application/json", "content-type": "application/json" };
  if (credential?.type === "token") {
    headers["vmware-api-session-id"] = credential.secret;
  } else if (credential?.username) {
    headers.authorization = `Basic ${Buffer.from(`${credential.username}:${credential.secret}`).toString("base64")}`;
  }
  return headers;
}

async function openSession(context: DiscoveryContext, base: string): Promise<{ headers: Record<string, string>; close: () => Promise<void> }> {
  if (context.credential?.type === "token") {
    return { headers: authHeaders(context.credential), close: async () => undefined };
  }

  const skipTlsVerify = shouldSkipTlsVerify(context.integration.config);
  const response = await fetchWithTlsPolicy(`${base}/api/session`, {
    method: "POST",
    headers: authHeaders(context.credential),
    signal: requestSignal(context, 30_000),
    redirect: "manual",
  }, skipTlsVerify);
  if (!response.ok) {
    throw new Error(`vCenter session request failed (HTTP ${response.status})`);
  }
  const sessionId = response.headers.get("vmware-api-session-id");
  if (!sessionId) throw new Error("vCenter did not return a session id");

  const headers = { accept: "application/json", "content-type": "application/json", "vmware-api-session-id": sessionId };
  return {
    headers,
    close: async () => {
      await fetchWithTlsPolicy(`${base}/api/session`, {
        method: "DELETE",
        headers,
        signal: AbortSignal.timeout(15_000),
        redirect: "manual",
      }, skipTlsVerify).catch(() => undefined);
    },
  };
}

async function getJson<T>(context: DiscoveryContext, base: string, path: string, headers: Record<string, string>): Promise<T> {
  const response = await fetchWithTlsPolicy(`${base}${path}`, {
    method: "GET",
    headers,
    signal: requestSignal(context),
    redirect: "manual",
  }, shouldSkipTlsVerify(context.integration.config));
  if (!response.ok) {
    throw new Error(`vCenter request ${path} failed (HTTP ${response.status})`);
  }
  return (await response.json()) as T;
}

async function tryGetJson<T>(context: DiscoveryContext, base: string, path: string, headers: Record<string, string>): Promise<T | null> {
  try {
    return await getJson<T>(context, base, path, headers);
  } catch {
    return null;
  }
}

function powerState(value: string | undefined): "powered_on" | "powered_off" | "suspended" | "unknown" {
  switch (value?.toUpperCase()) {
    case "POWERED_ON":
      return "powered_on";
    case "POWERED_OFF":
      return "powered_off";
    case "SUSPENDED":
      return "suspended";
    default:
      return "unknown";
  }
}

function connectionState(value: string | undefined): "connected" | "disconnected" | "not_responding" | "unknown" {
  switch (value?.toUpperCase()) {
    case "CONNECTED":
      return "connected";
    case "DISCONNECTED":
      return "disconnected";
    case "NOT_RESPONDING":
      return "not_responding";
    default:
      return "unknown";
  }
}

export const vmwareProvider: DiscoveryProvider = {
  type: "vmware",

  validate(integration) {
    if (!integration.endpoint) throw new UnprocessableError("VMware integrations require a vCenter endpoint");
  },

  async discover(context) {
    const integration = context.integration;
    const config = configOf(integration);
    const base = (integration.endpoint ?? "").replace(/\/+$/, "");
    if (!base) throw new UnprocessableError("VMware integrations require a vCenter endpoint");

    const session = await openSession(context, base);
    const manager: DiscoveredVmwareManager = {
      externalId: integration.id,
      name: integration.name,
      endpoint: base,
      version: null,
      managementIp: null,
    };

    // Opened lazily so integrations with no hosts never touch the vim API.
    let soapSession: SoapSession | null | undefined;
    async function loadHostHardware(hostIds: string[]): Promise<Map<string, HostHardware>> {
      if (config.fetchHostHardware === false || hostIds.length === 0) return new Map();

      if (soapSession === undefined) {
        try {
          soapSession = await openSoapSession(context, base);
        } catch (error) {
          context.logger.warn(
            { err: error, integrationId: integration.id },
            "vCenter SOAP login failed; ESXi CPU and memory totals will be skipped",
          );
          soapSession = null;
        }
      }
      if (!soapSession) return new Map();

      try {
        return await retrieveHostHardware(context, base, soapSession, hostIds);
      } catch (error) {
        context.logger.warn(
          { err: error, integrationId: integration.id },
          "vCenter SOAP host hardware lookup failed; ESXi CPU and memory totals will be skipped",
        );
        return new Map();
      }
    }

    try {
      const version = await tryGetJson<{ version?: string; build?: string }>(
        context,
        base,
        "/api/vcenter/system/version",
        session.headers,
      );
      if (version?.version) manager.version = version.version;

      const datacenters = await getJson<Array<{ datacenter: string; name: string }>>(
        context,
        base,
        "/api/vcenter/datacenter",
        session.headers,
      );
      const clusters = await getJson<Array<{ cluster: string; name: string; datacenter?: string }>>(
        context,
        base,
        "/api/vcenter/cluster",
        session.headers,
      );
      const datastores = config.includeDatastores === false
        ? []
        : await getJson<Array<VmwareSummary>>(context, base, "/api/vcenter/datastore", session.headers);

      const records: DiscoveredHost[] = [];
      const datastoreRecords = new Map<string, DiscoveredHost>();
      const discoveredVmIds = new Set<string>();

      let endpointHost = manager.name;
      try {
        endpointHost = new URL(base).hostname;
      } catch {
        // Keep the integration name when the endpoint is not a URL.
      }

      records.push({
        externalId: integration.id,
        hostname: endpointHost,
        assetTypeSlug: "vcenter",
        source: "vmware",
        fields: {
          displayName: manager.name,
          manufacturer: "VMware",
          model: "vCenter Server",
          managementIp: endpointHost,
          primaryIp: endpointHost,
          osVersion: manager.version ?? null,
          environmentName: config.environmentName,
        },
        vmware: { entity: "vcenter", manager },
      });

      for (const datacenter of datacenters) {
        const dc: DiscoveredDatacenter = { externalId: datacenter.datacenter, name: datacenter.name };
        const dcClusters = clusters.filter((cluster) => !cluster.datacenter || cluster.datacenter === datacenter.datacenter);
        const coveredHostIds = new Set<string>();

        records.push({
          externalId: datacenter.datacenter,
          hostname: `${datacenter.name}@${manager.name}`,
          assetTypeSlug: "datacenter",
          source: "vmware",
          fields: {
            displayName: datacenter.name,
            manufacturer: "VMware",
            model: "Datacenter",
            environmentName: config.environmentName,
          },
          vmware: { entity: "datacenter", manager, datacenter: dc },
        });

        for (const clusterSummary of dcClusters) {
          const cluster: DiscoveredCluster = {
            externalId: clusterSummary.cluster,
            name: clusterSummary.name,
            datacenterExternalId: datacenter.datacenter,
          };

          records.push({
            externalId: clusterSummary.cluster,
            hostname: `${clusterSummary.name}@${datacenter.name}@${manager.name}`,
            assetTypeSlug: "cluster",
            source: "vmware",
            fields: {
              displayName: clusterSummary.name,
              manufacturer: "VMware",
              model: "VMware Cluster",
              environmentName: config.environmentName,
            },
            vmware: { entity: "cluster", manager, datacenter: dc, cluster },
          });

          const hosts = await getJson<Array<VmwareSummary>>(
            context,
            base,
            `/api/vcenter/host?clusters=${encodeURIComponent(clusterSummary.cluster)}`,
            session.headers,
          );

          // REST host summaries carry no hardware data, so CPU/memory/firmware
          // come from one batched vim (SOAP) lookup per cluster.
          const hardwareByHost = await loadHostHardware(
            hosts.map((hostSummary) => hostSummary.host ?? hostSummary.name).filter((id): id is string => Boolean(id)),
          );

          for (const hostSummary of hosts) {
            const hostId = hostSummary.host ?? hostSummary.name;
            if (hostId) coveredHostIds.add(hostId);
            const hardware = hardwareByHost.get(hostId);
            const version = hardware?.version ?? hostSummary.version ?? null;
            const buildNumber = hardware?.buildNumber ?? (hostSummary.build ? String(hostSummary.build) : null);
            const cpuCores = hardware?.cpuCores ?? hostSummary.cpu_count ?? null;
            const cpuModel = hardware?.cpuModel ?? null;
            const memoryMb =
              hardware?.memoryBytes != null
                ? Math.round(hardware.memoryBytes / (1024 * 1024))
                : (hostSummary.memory_size_MiB ?? null);

            records.push({
              externalId: hostId,
              hostname: hostSummary.name,
              assetTypeSlug: "hypervisor",
              source: "vmware",
              fields: {
                displayName: hostSummary.name,
                manufacturer: hardware?.manufacturer ?? "VMware",
                model: hardware?.model ?? "ESXi",
                ...(version !== null ? { osVersion: version } : {}),
                ...(cpuModel !== null ? { cpuModel } : {}),
                ...(cpuCores !== null ? { cpuCores } : {}),
                ...(memoryMb !== null ? { memoryMb } : {}),
                environmentName: config.environmentName,
              },
              operatingSystem: version
                ? { name: "VMware ESXi", version: String(version), family: "other" }
                : undefined,
              vmware: {
                entity: "hypervisor",
                manager,
                datacenter: dc,
                cluster,
                hypervisor: {
                  externalId: hostId,
                  hostname: hostSummary.name,
                  clusterExternalId: clusterSummary.cluster,
                  version,
                  buildNumber,
                  connectionState: connectionState(hostSummary.connection_state),
                  cpuModel,
                  cpuCores,
                  memoryMb,
                  vmCount: null,
                },
              },
            });
          }

          const vms = await getJson<Array<VmwareSummary>>(
            context,
            base,
            `/api/vcenter/vm?clusters=${encodeURIComponent(clusterSummary.cluster)}`,
            session.headers,
          );

          for (const vmSummary of vms) {
            const vmId = vmSummary.vm ?? vmSummary.name;
            discoveredVmIds.add(vmId);
            const detail = (config.fetchVmDetails === false
              ? (vmSummary as VmwareVmDetail)
              : (await tryGetJson<VmwareVmDetail>(context, base, `/api/vcenter/vm/${vmId}`, session.headers)) ?? vmSummary) as VmwareVmDetail;
            const guest = config.includeGuestIdentity === false
              ? null
              : await tryGetJson<VmwareGuestIdentity>(context, base, `/api/vcenter/vm/${vmId}/guest/identity`, session.headers);
            const guestOs = detail.guest_OS ?? detail.guest_os ?? guest?.guest_OS ?? guest?.guest_os ?? null;
            const diskUsage = await fetchVmDiskUsage(context, base, vmId, detail, session.headers, config);

            records.push({
              externalId: vmId,
              hostname: guest?.host_name || guest?.name || vmSummary.name,
              assetTypeSlug: "virtual_machine",
              source: "vmware",
              fields: {
                displayName: vmSummary.name,
                primaryIp: guest?.ip_address ?? null,
                cpuCores: detail.cpu_count ?? vmSummary.cpu_count ?? null,
                memoryMb: detail.memory_size_MiB ?? vmSummary.memory_size_MiB ?? null,
                ...(diskUsage.provisionedBytes !== null ? { diskBytes: diskUsage.provisionedBytes } : {}),
                environmentName: config.environmentName,
              },
              operatingSystem: guestOs ? { name: guestOs, version: "" , family: "other" } : undefined,
              vmware: {
                entity: "virtual_machine",
                manager,
                datacenter: dc,
                cluster,
                virtualMachine: {
                  externalId: vmId,
                  name: vmSummary.name,
                  hypervisorExternalId: detail.host ?? null,
                  clusterExternalId: detail.cluster ?? clusterSummary.cluster,
                  guestOs,
                  guestOsVersion: null,
                  powerState: powerState(detail.power_state ?? vmSummary.power_state),
                  vcpu: detail.cpu_count ?? vmSummary.cpu_count ?? null,
                  memoryMb: detail.memory_size_MiB ?? vmSummary.memory_size_MiB ?? null,
                  ...(diskUsage.provisionedBytes !== null ? { provisionedDiskBytes: diskUsage.provisionedBytes } : {}),
                  ...(diskUsage.usedBytes !== null ? { usedDiskBytes: diskUsage.usedBytes } : {}),
                  biosUuid: detail.bios_uuid ?? null,
                  instanceUuid: detail.instance_uuid ?? null,
                  toolsStatus: null,
                  datastoreExternalIds: detail.datastores ?? [],
                },
              },
            });
          }
        }

        // Standalone ESXi hosts are not members of a cluster. The cluster-scoped
        // VM query above does not return their guests, so discover them explicitly.
        const datacenterHosts = await getJson<Array<VmwareSummary>>(
          context,
          base,
          `/api/vcenter/host?datacenters=${encodeURIComponent(datacenter.datacenter)}`,
          session.headers,
        );
        const standaloneHosts = datacenterHosts.filter((hostSummary) => {
          const hostId = hostSummary.host ?? hostSummary.name;
          return Boolean(hostId) && !coveredHostIds.has(hostId);
        });
        const standaloneHardware = await loadHostHardware(
          standaloneHosts.map((hostSummary) => hostSummary.host ?? hostSummary.name).filter((id): id is string => Boolean(id)),
        );

        for (const hostSummary of standaloneHosts) {
          const hostId = hostSummary.host ?? hostSummary.name;
          const hardware = standaloneHardware.get(hostId);
          const version = hardware?.version ?? hostSummary.version ?? null;
          const buildNumber = hardware?.buildNumber ?? (hostSummary.build ? String(hostSummary.build) : null);
          const cpuCores = hardware?.cpuCores ?? hostSummary.cpu_count ?? null;
          const cpuModel = hardware?.cpuModel ?? null;
          const memoryMb =
            hardware?.memoryBytes != null
              ? Math.round(hardware.memoryBytes / (1024 * 1024))
              : (hostSummary.memory_size_MiB ?? null);
          const vms = await getJson<Array<VmwareSummary>>(
            context,
            base,
            `/api/vcenter/vm?hosts=${encodeURIComponent(hostId)}`,
            session.headers,
          );

          records.push({
            externalId: hostId,
            hostname: hostSummary.name,
            assetTypeSlug: "hypervisor",
            source: "vmware",
            fields: {
              displayName: hostSummary.name,
              manufacturer: hardware?.manufacturer ?? "VMware",
              model: hardware?.model ?? "ESXi",
              ...(version !== null ? { osVersion: version } : {}),
              ...(cpuModel !== null ? { cpuModel } : {}),
              ...(cpuCores !== null ? { cpuCores } : {}),
              ...(memoryMb !== null ? { memoryMb } : {}),
              environmentName: config.environmentName,
            },
            operatingSystem: version
              ? { name: "VMware ESXi", version: String(version), family: "other" }
              : undefined,
            vmware: {
              entity: "hypervisor",
              manager,
              datacenter: dc,
              hypervisor: {
                externalId: hostId,
                hostname: hostSummary.name,
                clusterExternalId: null,
                version,
                buildNumber,
                connectionState: connectionState(hostSummary.connection_state),
                cpuModel,
                cpuCores,
                memoryMb,
                vmCount: vms.length,
              },
            },
          });

          for (const vmSummary of vms) {
            const vmId = vmSummary.vm ?? vmSummary.name;
            discoveredVmIds.add(vmId);
            const detail = (config.fetchVmDetails === false
              ? (vmSummary as VmwareVmDetail)
              : (await tryGetJson<VmwareVmDetail>(context, base, `/api/vcenter/vm/${vmId}`, session.headers)) ?? vmSummary) as VmwareVmDetail;
            const guest = config.includeGuestIdentity === false
              ? null
              : await tryGetJson<VmwareGuestIdentity>(context, base, `/api/vcenter/vm/${vmId}/guest/identity`, session.headers);
            const guestOs = detail.guest_OS ?? detail.guest_os ?? guest?.guest_OS ?? guest?.guest_os ?? null;
            const diskUsage = await fetchVmDiskUsage(context, base, vmId, detail, session.headers, config);

            records.push({
              externalId: vmId,
              hostname: guest?.host_name || guest?.name || vmSummary.name,
              assetTypeSlug: "virtual_machine",
              source: "vmware",
              fields: {
                displayName: vmSummary.name,
                primaryIp: guest?.ip_address ?? null,
                cpuCores: detail.cpu_count ?? vmSummary.cpu_count ?? null,
                memoryMb: detail.memory_size_MiB ?? vmSummary.memory_size_MiB ?? null,
                ...(diskUsage.provisionedBytes !== null ? { diskBytes: diskUsage.provisionedBytes } : {}),
                environmentName: config.environmentName,
              },
              operatingSystem: guestOs ? { name: guestOs, version: "", family: "other" } : undefined,
              vmware: {
                entity: "virtual_machine",
                manager,
                datacenter: dc,
                virtualMachine: {
                  externalId: vmId,
                  name: vmSummary.name,
                  hypervisorExternalId: hostId,
                  clusterExternalId: null,
                  guestOs,
                  guestOsVersion: null,
                  powerState: powerState(detail.power_state ?? vmSummary.power_state),
                  vcpu: detail.cpu_count ?? vmSummary.cpu_count ?? null,
                  memoryMb: detail.memory_size_MiB ?? vmSummary.memory_size_MiB ?? null,
                  ...(diskUsage.provisionedBytes !== null ? { provisionedDiskBytes: diskUsage.provisionedBytes } : {}),
                  ...(diskUsage.usedBytes !== null ? { usedDiskBytes: diskUsage.usedBytes } : {}),
                  biosUuid: detail.bios_uuid ?? null,
                  instanceUuid: detail.instance_uuid ?? null,
                  toolsStatus: null,
                  datastoreExternalIds: detail.datastores ?? [],
                },
              },
            });
          }
        }
      }

      // A few VMs can appear in the global VM list without being returned by a
      // cluster or host scoped query (orphaned/inaccessible guests). Include
      // them as unplaced VMs so the inventory count stays complete.
      const allVms = await tryGetJson<Array<VmwareSummary>>(context, base, "/api/vcenter/vm", session.headers);
      if (allVms) {
        let unplaced = 0;
        for (const vmSummary of allVms) {
          const vmId = vmSummary.vm ?? vmSummary.name;
          if (discoveredVmIds.has(vmId)) continue;
          discoveredVmIds.add(vmId);
          unplaced += 1;
          const detail = (config.fetchVmDetails === false
            ? (vmSummary as VmwareVmDetail)
            : (await tryGetJson<VmwareVmDetail>(context, base, `/api/vcenter/vm/${vmId}`, session.headers)) ?? vmSummary) as VmwareVmDetail;
          const guest = config.includeGuestIdentity === false
            ? null
            : await tryGetJson<VmwareGuestIdentity>(context, base, `/api/vcenter/vm/${vmId}/guest/identity`, session.headers);
          const guestOs = detail.guest_OS ?? detail.guest_os ?? guest?.guest_OS ?? guest?.guest_os ?? null;
          const diskUsage = await fetchVmDiskUsage(context, base, vmId, detail, session.headers, config);

          records.push({
            externalId: vmId,
            hostname: guest?.host_name || guest?.name || vmSummary.name,
            assetTypeSlug: "virtual_machine",
            source: "vmware",
            fields: {
              displayName: vmSummary.name,
              primaryIp: guest?.ip_address ?? null,
              cpuCores: detail.cpu_count ?? vmSummary.cpu_count ?? null,
              memoryMb: detail.memory_size_MiB ?? vmSummary.memory_size_MiB ?? null,
              ...(diskUsage.provisionedBytes !== null ? { diskBytes: diskUsage.provisionedBytes } : {}),
              environmentName: config.environmentName,
            },
            operatingSystem: guestOs ? { name: guestOs, version: "", family: "other" } : undefined,
            vmware: {
              entity: "virtual_machine",
              manager,
              virtualMachine: {
                externalId: vmId,
                name: vmSummary.name,
                hypervisorExternalId: null,
                clusterExternalId: null,
                guestOs,
                guestOsVersion: null,
                powerState: powerState(detail.power_state ?? vmSummary.power_state),
                vcpu: detail.cpu_count ?? vmSummary.cpu_count ?? null,
                memoryMb: detail.memory_size_MiB ?? vmSummary.memory_size_MiB ?? null,
                ...(diskUsage.provisionedBytes !== null ? { provisionedDiskBytes: diskUsage.provisionedBytes } : {}),
                ...(diskUsage.usedBytes !== null ? { usedDiskBytes: diskUsage.usedBytes } : {}),
                biosUuid: detail.bios_uuid ?? null,
                instanceUuid: detail.instance_uuid ?? null,
                toolsStatus: null,
                datastoreExternalIds: detail.datastores ?? [],
              },
            },
          });
        }
        if (unplaced > 0) {
          context.logger.warn({ integrationId: integration.id, unplacedVms: unplaced }, "vCenter VMs without cluster/host placement were included");
        }
      }

      for (const datastore of datastores) {
        const datastoreId = datastore.datastore ?? datastore.name;
        if (datastoreRecords.has(datastoreId)) continue;
        const total = datastore.capacity ?? 0;
        const free = datastore.free_space ?? 0;
        const used = Math.max(0, total - free);
        datastoreRecords.set(datastoreId, {
          externalId: datastoreId,
          hostname: `${datastore.name}@${manager.name}`,
          assetTypeSlug: "datastore",
          source: "vmware",
          fields: {
            displayName: datastore.name,
            manufacturer: "VMware",
            model: datastore.type ?? "Datastore",
            diskBytes: total,
            environmentName: config.environmentName,
          },
          vmware: {
            entity: "datastore",
            manager,
            datastore: {
              externalId: datastoreId,
              name: datastore.name,
              type: datastore.type ?? null,
              accessType: null,
              capacityBytes: total,
              usedBytes: used,
              freeBytes: free,
              usagePercent: total > 0 ? Math.round((used / total) * 10_000) / 100 : 0,
            },
          },
        });
      }

      return [...records, ...datastoreRecords.values()];
    } finally {
      if (soapSession) await soapSession.close().catch(() => undefined);
      await session.close();
    }
  },
};
