import { buildExportFile } from "../../lib/export";
import { prisma } from "../../lib/prisma";
import { NotFoundError } from "../../lib/errors";

export interface ReportColumn {
  key: string;
  label: string;
  width?: number;
}

export interface ReportDefinition {
  key: string;
  name: string;
  description: string;
  columns: ReportColumn[];
  run: () => Promise<Array<Record<string, unknown>>>;
}

const day = 86_400_000;

function iso(value: Date | null | undefined): string | null {
  return value ? value.toISOString() : null;
}

export const REPORTS: ReportDefinition[] = [
  {
    key: "total-infrastructure-inventory",
    name: "Total Infrastructure Inventory",
    description: "All active assets with type, environment, status and ownership.",
    columns: [
      { key: "hostname", label: "Hostname", width: 36 },
      { key: "displayName", label: "Display Name", width: 28 },
      { key: "assetType", label: "Asset Type", width: 20 },
      { key: "environment", label: "Environment", width: 16 },
      { key: "status", label: "Status", width: 12 },
      { key: "primaryIp", label: "Primary IP", width: 16 },
      { key: "ownerName", label: "Owner", width: 22 },
      { key: "manufacturer", label: "Manufacturer", width: 16 },
      { key: "model", label: "Model", width: 22 },
      { key: "serialNumber", label: "Serial Number", width: 20 },
    ],
    run: async () => {
      const assets = await prisma.asset.findMany({
        where: { deletedAt: null, status: { not: "archived" } },
        include: { assetType: true, environment: true },
        orderBy: { hostname: "asc" },
        take: 5000,
      });
      return assets.map((asset) => ({
        hostname: asset.hostname,
        displayName: asset.displayName,
        assetType: asset.assetType.name,
        environment: asset.environment?.name ?? "",
        status: asset.status,
        primaryIp: asset.primaryIp,
        ownerName: asset.ownerName,
        manufacturer: asset.manufacturer,
        model: asset.model,
        serialNumber: asset.serialNumber,
      }));
    },
  },
  {
    key: "servers-by-environment",
    name: "Servers by Environment",
    description: "Physical and virtual server counts grouped by environment.",
    columns: [
      { key: "environment", label: "Environment", width: 22 },
      { key: "physicalServers", label: "Physical Servers", width: 18 },
      { key: "virtualMachines", label: "Virtual Machines", width: 18 },
      { key: "total", label: "Total", width: 10 },
    ],
    run: async () => {
      const environments = await prisma.environment.findMany({ orderBy: { sortOrder: "asc" } });
      const assets = await prisma.asset.findMany({
        where: { deletedAt: null, assetType: { category: { in: ["physical_server", "virtual_machine"] } } },
        select: { environmentId: true, assetType: { select: { category: true } } },
      });
      return environments.map((environment) => {
        const scoped = assets.filter((asset) => asset.environmentId === environment.id);
        const physicalServers = scoped.filter((asset) => asset.assetType.category === "physical_server").length;
        const virtualMachines = scoped.filter((asset) => asset.assetType.category === "virtual_machine").length;
        return { environment: environment.name, physicalServers, virtualMachines, total: scoped.length };
      });
    },
  },
  {
    key: "servers-by-operating-system",
    name: "Servers by Operating System",
    description: "Asset counts grouped by operating system and version.",
    columns: [
      { key: "operatingSystem", label: "Operating System", width: 34 },
      { key: "family", label: "Family", width: 12 },
      { key: "count", label: "Assets", width: 10 },
    ],
    run: async () => {
      const rows = await prisma.asset.groupBy({
        by: ["operatingSystemId"],
        where: { deletedAt: null, operatingSystemId: { not: null } },
        _count: { _all: true },
      });
      const systems = await prisma.operatingSystem.findMany();
      const byId = new Map(systems.map((os) => [os.id, os]));
      return rows.map((row) => {
        const os = row.operatingSystemId ? byId.get(row.operatingSystemId) : undefined;
        return { operatingSystem: os ? `${os.name} ${os.version}` : "Unknown", family: os?.family ?? "", count: row._count._all };
      });
    },
  },
  {
    key: "vmware-inventory",
    name: "VMware Inventory",
    description: "Virtual machines with hypervisor, cluster and datastore placement.",
    columns: [
      { key: "vm", label: "VM", width: 36 },
      { key: "powerState", label: "Power State", width: 14 },
      { key: "vcpu", label: "vCPU", width: 8 },
      { key: "memoryGb", label: "Memory (GB)", width: 12 },
      { key: "guestOs", label: "Guest OS", width: 28 },
      { key: "hypervisor", label: "ESXi Host", width: 32 },
      { key: "cluster", label: "Cluster", width: 22 },
      { key: "datastores", label: "Datastores", width: 26 },
    ],
    run: async () => {
      const vms = await prisma.virtualMachine.findMany({
        include: {
          asset: { select: { hostname: true, displayName: true } },
          hypervisor: { include: { asset: { select: { hostname: true } } } },
          cluster: true,
          datastores: { include: { datastore: { select: { name: true } } } },
        },
        take: 5000,
      });
      return vms.map((vm) => ({
        vm: vm.asset.displayName ?? vm.asset.hostname,
        powerState: vm.powerState,
        vcpu: vm.vcpu,
        memoryGb: vm.memoryMb !== null ? Math.round((vm.memoryMb / 1024) * 100) / 100 : null,
        guestOs: vm.guestOs,
        hypervisor: vm.hypervisor?.asset.hostname ?? "",
        cluster: vm.cluster?.name ?? "",
        datastores: vm.datastores.map((item) => item.datastore.name).join(", "),
      }));
    },
  },
  {
    key: "storage-capacity",
    name: "Storage Capacity",
    description: "Capacity, used and free space per storage system.",
    columns: [
      { key: "name", label: "Storage System", width: 28 },
      { key: "vendor", label: "Vendor", width: 12 },
      { key: "model", label: "Model", width: 24 },
      { key: "totalBytes", label: "Total (bytes)", width: 18 },
      { key: "usedBytes", label: "Used (bytes)", width: 18 },
      { key: "freeBytes", label: "Free (bytes)", width: 18 },
      { key: "usagePercent", label: "Usage %", width: 12 },
      { key: "healthStatus", label: "Health", width: 12 },
    ],
    run: async () => {
      const systems = await prisma.storageSystem.findMany({
        where: { deletedAt: null, AND: [{ OR: [{ assetId: null }, { asset: { deletedAt: null } }] }] },
        orderBy: { name: "asc" },
      });
      return systems.map((system) => ({
        name: system.name,
        vendor: system.vendor,
        model: system.model,
        totalBytes: system.totalBytes.toString(),
        usedBytes: system.usedBytes.toString(),
        freeBytes: system.freeBytes.toString(),
        usagePercent: system.usagePercent,
        healthStatus: system.healthStatus,
      }));
    },
  },
  {
    key: "storage-utilization",
    name: "Storage Utilization",
    description: "Pool-level utilization for capacity planning.",
    columns: [
      { key: "system", label: "Storage System", width: 26 },
      { key: "pool", label: "Pool", width: 26 },
      { key: "totalBytes", label: "Total (bytes)", width: 18 },
      { key: "usedBytes", label: "Used (bytes)", width: 18 },
      { key: "usagePercent", label: "Usage %", width: 12 },
      { key: "volumes", label: "Volumes", width: 10 },
    ],
    run: async () => {
      const pools = await prisma.storagePool.findMany({
        include: { storageSystem: { select: { name: true, deletedAt: true } }, _count: { select: { volumes: true } } },
        where: {
          storageSystem: {
            deletedAt: null,
            AND: [{ OR: [{ assetId: null }, { asset: { deletedAt: null } }] }],
          },
        },
      });
      return pools.map((pool) => ({
        system: pool.storageSystem.name,
        pool: pool.name,
        totalBytes: pool.totalBytes.toString(),
        usedBytes: pool.usedBytes.toString(),
        usagePercent: pool.usagePercent,
        volumes: pool._count.volumes,
      }));
    },
  },
  {
    key: "application-inventory",
    name: "Application Inventory",
    description: "All applications with ownership, criticality and status.",
    columns: [
      { key: "name", label: "Application", width: 28 },
      { key: "code", label: "Code", width: 14 },
      { key: "criticality", label: "Criticality", width: 12 },
      { key: "status", label: "Status", width: 14 },
      { key: "environment", label: "Environment", width: 16 },
      { key: "businessOwner", label: "Business Owner", width: 24 },
      { key: "technicalOwner", label: "Technical Owner", width: 24 },
      { key: "servers", label: "Servers", width: 10 },
    ],
    run: async () => {
      const apps = await prisma.application.findMany({
        where: { deletedAt: null },
        include: { environment: true, _count: { select: { servers: true } } },
        orderBy: { name: "asc" },
      });
      return apps.map((app) => ({
        name: app.name,
        code: app.code,
        criticality: app.criticality,
        status: app.status,
        environment: app.environment?.name ?? "",
        businessOwner: app.businessOwner,
        technicalOwner: app.technicalOwner,
        servers: app._count.servers,
      }));
    },
  },
  {
    key: "application-server-mapping",
    name: "Application-to-Server Mapping",
    description: "Which assets host which applications.",
    columns: [
      { key: "application", label: "Application", width: 28 },
      { key: "code", label: "Code", width: 14 },
      { key: "hostname", label: "Hostname", width: 36 },
      { key: "role", label: "Role", width: 14 },
      { key: "primaryIp", label: "Primary IP", width: 16 },
      { key: "assetStatus", label: "Asset Status", width: 14 },
    ],
    run: async () => {
      const links = await prisma.applicationServer.findMany({
        where: { application: { deletedAt: null }, asset: { deletedAt: null } },
        include: {
          application: { select: { name: true, code: true } },
          asset: { select: { hostname: true, primaryIp: true, status: true } },
        },
      });
      return links.map((link) => ({
        application: link.application.name,
        code: link.application.code,
        hostname: link.asset.hostname,
        role: link.role,
        primaryIp: link.asset.primaryIp,
        assetStatus: link.asset.status,
      }));
    },
  },
  {
    key: "network-inventory",
    name: "Network Inventory",
    description: "Network devices with vendor, firmware and location.",
    columns: [
      { key: "hostname", label: "Hostname", width: 36 },
      { key: "deviceRole", label: "Role", width: 16 },
      { key: "vendor", label: "Vendor", width: 14 },
      { key: "model", label: "Model", width: 24 },
      { key: "managementIp", label: "Management IP", width: 16 },
      { key: "firmware", label: "Firmware", width: 16 },
      { key: "environment", label: "Environment", width: 16 },
    ],
    run: async () => {
      const devices = await prisma.networkDevice.findMany({
        where: { deletedAt: null },
        include: { environment: true },
        orderBy: { hostname: "asc" },
      });
      return devices.map((device) => ({
        hostname: device.hostname,
        deviceRole: device.deviceRole,
        vendor: device.vendor,
        model: device.model,
        managementIp: device.managementIp,
        firmware: device.firmware,
        environment: device.environment?.name ?? "",
      }));
    },
  },
  {
    key: "ip-address-inventory",
    name: "IP Address Inventory",
    description: "IP allocation across subnets, VLANs and assets.",
    columns: [
      { key: "address", label: "IP Address", width: 18 },
      { key: "subnet", label: "Subnet", width: 18 },
      { key: "vlan", label: "VLAN", width: 12 },
      { key: "assignmentStatus", label: "Status", width: 12 },
      { key: "hostname", label: "Hostname", width: 36 },
      { key: "asset", label: "Assigned Asset", width: 36 },
      { key: "environment", label: "Environment", width: 16 },
    ],
    run: async () => {
      const ips = await prisma.iPAddress.findMany({
        include: { subnet: true, vlan: true, asset: { select: { hostname: true } }, environment: true },
        orderBy: { address: "asc" },
        take: 5000,
      });
      return ips.map((ip) => ({
        address: ip.address,
        subnet: ip.subnet?.cidr ?? "",
        vlan: ip.vlan?.vlanId ?? "",
        assignmentStatus: ip.assignmentStatus,
        hostname: ip.hostname,
        asset: ip.asset?.hostname ?? "",
        environment: ip.environment?.name ?? "",
      }));
    },
  },
  {
    key: "service-port-inventory",
    name: "Service and Port Inventory",
    description: "Listening services and ports per asset, including documented firewall rules.",
    columns: [
      { key: "hostname", label: "Hostname", width: 36 },
      { key: "portNumber", label: "Port", width: 8 },
      { key: "protocol", label: "Protocol", width: 10 },
      { key: "serviceName", label: "Service", width: 20 },
      { key: "processName", label: "Process", width: 20 },
      { key: "bindAddress", label: "Bind Address", width: 16 },
      { key: "source", label: "Source", width: 12 },
      { key: "firewallRule", label: "Firewall Rule", width: 12 },
    ],
    run: async () => {
      const ports = await prisma.port.findMany({
        where: { asset: { deletedAt: null } },
        include: { asset: { select: { hostname: true } } },
        orderBy: [{ portNumber: "asc" }],
        take: 5000,
      });
      return ports.map((port) => ({
        hostname: port.asset.hostname,
        portNumber: port.portNumber,
        protocol: port.protocol,
        serviceName: port.serviceName,
        processName: port.processName,
        bindAddress: port.bindAddress,
        source: port.source,
        firewallRule: port.isFirewallRule ? "Yes" : "No",
      }));
    },
  },
  {
    key: "assets-without-owners",
    name: "Assets Without Owners",
    description: "Assets missing an owner name or email address.",
    columns: [
      { key: "hostname", label: "Hostname", width: 36 },
      { key: "assetType", label: "Asset Type", width: 20 },
      { key: "environment", label: "Environment", width: 16 },
      { key: "status", label: "Status", width: 12 },
      { key: "ownerName", label: "Owner", width: 22 },
      { key: "ownerEmail", label: "Owner Email", width: 28 },
    ],
    run: async () => {
      const assets = await prisma.asset.findMany({
        where: {
          deletedAt: null,
          OR: [{ ownerName: null }, { ownerEmail: null }],
        },
        include: { assetType: true, environment: true },
        orderBy: { hostname: "asc" },
      });
      return assets.map((asset) => ({
        hostname: asset.hostname,
        assetType: asset.assetType.name,
        environment: asset.environment?.name ?? "",
        status: asset.status,
        ownerName: asset.ownerName,
        ownerEmail: asset.ownerEmail,
      }));
    },
  },
  {
    key: "assets-not-recently-discovered",
    name: "Assets Not Recently Discovered",
    description: "Discovered assets without a successful sync in the last 90 days.",
    columns: [
      { key: "hostname", label: "Hostname", width: 36 },
      { key: "assetType", label: "Asset Type", width: 20 },
      { key: "source", label: "Source", width: 14 },
      { key: "lastDiscoveredAt", label: "Last Discovered", width: 24 },
    ],
    run: async () => {
      const cutoff = new Date(Date.now() - 90 * day);
      const assets = await prisma.asset.findMany({
        where: {
          deletedAt: null,
          source: { not: "manual" },
          OR: [{ lastDiscoveredAt: null }, { lastDiscoveredAt: { lt: cutoff } }],
        },
        include: { assetType: true },
        orderBy: { hostname: "asc" },
      });
      return assets.map((asset) => ({
        hostname: asset.hostname,
        assetType: asset.assetType.name,
        source: asset.source,
        lastDiscoveredAt: iso(asset.lastDiscoveredAt),
      }));
    },
  },
  {
    key: "maintenance-history",
    name: "Maintenance History",
    description: "Recorded maintenance activity across all assets.",
    columns: [
      { key: "asset", label: "Asset", width: 36 },
      { key: "title", label: "Maintenance", width: 40 },
      { key: "type", label: "Type", width: 14 },
      { key: "startTime", label: "Start", width: 24 },
      { key: "endTime", label: "End", width: 24 },
      { key: "performedBy", label: "Performed By", width: 22 },
      { key: "result", label: "Result", width: 12 },
    ],
    run: async () => {
      const records = await prisma.maintenanceRecord.findMany({
        where: { deletedAt: null },
        include: { asset: { select: { hostname: true } } },
        orderBy: { startTime: "desc" },
        take: 5000,
      });
      return records.map((record) => ({
        asset: record.asset.hostname,
        title: record.title,
        type: record.type,
        startTime: iso(record.startTime),
        endTime: iso(record.endTime),
        performedBy: record.performedBy,
        result: record.result,
      }));
    },
  },
  {
    key: "stale-assets",
    name: "Stale Assets",
    description: "Assets not returned by their most recent discovery run and awaiting review.",
    columns: [
      { key: "hostname", label: "Hostname", width: 36 },
      { key: "assetType", label: "Asset Type", width: 20 },
      { key: "source", label: "Source", width: 14 },
      { key: "lastDiscoveredAt", label: "Last Discovered", width: 24 },
      { key: "staleAt", label: "Flagged Stale", width: 24 },
      { key: "ownerName", label: "Owner", width: 22 },
    ],
    run: async () => {
      const assets = await prisma.asset.findMany({
        where: { deletedAt: null, staleAt: { not: null } },
        include: { assetType: true },
        orderBy: { staleAt: "desc" },
        take: 5000,
      });
      return assets.map((asset) => ({
        hostname: asset.hostname,
        assetType: asset.assetType.name,
        source: asset.source,
        lastDiscoveredAt: iso(asset.lastDiscoveredAt),
        staleAt: iso(asset.staleAt),
        ownerName: asset.ownerName,
      }));
    },
  },
  {
    key: "discovery-health",
    name: "Discovery Health",
    description: "Discovery job outcomes grouped by source and status.",
    columns: [
      { key: "source", label: "Source", width: 16 },
      { key: "status", label: "Status", width: 20 },
      { key: "jobs", label: "Jobs", width: 10 },
      { key: "errors", label: "Errors", width: 10 },
      { key: "lastRun", label: "Last Run", width: 24 },
    ],
    run: async () => {
      const groups = await prisma.discoveryJob.groupBy({
        by: ["source", "status"],
        _count: { _all: true },
        _sum: { errorCount: true },
        _max: { createdAt: true },
      });
      return groups.map((group) => ({
        source: group.source,
        status: group.status,
        jobs: group._count._all,
        errors: group._sum.errorCount ?? 0,
        lastRun: iso(group._max.createdAt),
      }));
    },
  },
  {
    key: "storage-capacity-trends",
    name: "Storage Capacity Trends",
    description: "Recent capacity snapshots for storage systems.",
    columns: [
      { key: "system", label: "Storage System", width: 30 },
      { key: "capturedAt", label: "Captured", width: 24 },
      { key: "totalBytes", label: "Total (bytes)", width: 18 },
      { key: "usedBytes", label: "Used (bytes)", width: 18 },
      { key: "freeBytes", label: "Free (bytes)", width: 18 },
      { key: "usagePercent", label: "Usage %", width: 12 },
    ],
    run: async () => {
      const systems = await prisma.storageSystem.findMany({
        where: { deletedAt: null },
        select: { id: true, name: true },
        take: 1000,
      });
      const names = new Map(systems.map((system) => [system.id, system.name]));
      const snapshots = await prisma.capacitySnapshot.findMany({
        where: { entityType: "storage_system", entityId: { in: [...names.keys()] } },
        orderBy: { capturedAt: "desc" },
        take: 5000,
      });
      return snapshots.map((snapshot) => ({
        system: names.get(snapshot.entityId) ?? snapshot.entityId,
        capturedAt: iso(snapshot.capturedAt),
        totalBytes: snapshot.totalBytes.toString(),
        usedBytes: snapshot.usedBytes.toString(),
        freeBytes: snapshot.freeBytes.toString(),
        usagePercent: snapshot.usagePercent,
      }));
    },
  },
  {
    key: "kubernetes-workloads",
    name: "Kubernetes Workloads",
    description: "Deployments, StatefulSets and DaemonSets with replica health per cluster.",
    columns: [
      { key: "cluster", label: "Cluster", width: 26 },
      { key: "namespace", label: "Namespace", width: 24 },
      { key: "kind", label: "Kind", width: 14 },
      { key: "name", label: "Workload", width: 34 },
      { key: "status", label: "Status", width: 16 },
      { key: "desired", label: "Desired", width: 10 },
      { key: "ready", label: "Ready", width: 8 },
      { key: "available", label: "Available", width: 10 },
    ],
    run: async () => {
      const workloads = await prisma.kubernetesWorkload.findMany({
        where: { cluster: { deletedAt: null } },
        include: { cluster: { select: { name: true } } },
        orderBy: [{ namespace: "asc" }, { name: "asc" }],
        take: 5000,
      });
      return workloads.map((workload) => ({
        cluster: workload.cluster.name,
        namespace: workload.namespace,
        kind: workload.kind,
        name: workload.name,
        status: workload.status,
        desired: workload.replicasDesired ?? 0,
        ready: workload.replicasReady ?? 0,
        available: workload.replicasAvailable ?? 0,
      }));
    },
  },
  {
    key: "kubernetes-cluster-capacity",
    name: "Kubernetes Cluster Capacity",
    description: "Node capacity and pod counts per Kubernetes cluster.",
    columns: [
      { key: "cluster", label: "Cluster", width: 28 },
      { key: "version", label: "Version", width: 14 },
      { key: "nodes", label: "Nodes", width: 8 },
      { key: "readyNodes", label: "Ready", width: 8 },
      { key: "namespaces", label: "Namespaces", width: 12 },
      { key: "workloads", label: "Workloads", width: 10 },
      { key: "pods", label: "Pods", width: 8 },
      { key: "cpuCores", label: "CPU Cores", width: 10 },
      { key: "memoryGb", label: "Memory (GB)", width: 12 },
    ],
    run: async () => {
      const clusters = await prisma.kubernetesCluster.findMany({
        where: { deletedAt: null },
        include: { nodes: { select: { status: true, cpuCapacityCores: true, memoryCapacityMb: true } } },
        orderBy: { name: "asc" },
      });
      return clusters.map((cluster) => ({
        cluster: cluster.name,
        version: cluster.version,
        nodes: cluster.nodes.length,
        readyNodes: cluster.nodes.filter((node) => node.status === "Ready").length,
        namespaces: cluster.namespaceCount,
        workloads: cluster.workloadCount,
        pods: cluster.podCount,
        cpuCores: cluster.nodes.reduce((total, node) => total + (node.cpuCapacityCores ?? 0), 0),
        memoryGb: Math.round(cluster.nodes.reduce((total, node) => total + (node.memoryCapacityMb ?? 0), 0) / 1024),
      }));
    },
  },
];

export function listReports() {
  return REPORTS.map(({ key, name, description, columns }) => ({ key, name, description, columns }));
}

export function getReport(key: string): ReportDefinition {
  const report = REPORTS.find((item) => item.key === key);
  if (!report) throw new NotFoundError("Report");
  return report;
}

export async function runReport(key: string) {
  const report = getReport(key);
  const rows = await report.run();
  return { key: report.key, name: report.name, description: report.description, columns: report.columns, rows, rowCount: rows.length };
}

export async function exportReport(key: string, format: "csv" | "xlsx") {
  const report = await runReport(key);
  return buildExportFile(report.key, report.columns, report.rows, format);
}
