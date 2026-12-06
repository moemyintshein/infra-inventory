import { PrismaClient, type AssetCategory } from "@prisma/client";
import { ALL_PERMISSION_KEYS, PERMISSIONS, ROLE_DEFINITIONS } from "@infravault/shared";

const prisma = new PrismaClient();

const ASSET_TYPES: Array<{ name: string; slug: string; category: AssetCategory; icon: string }> = [
  { name: "Physical Server", slug: "physical_server", category: "physical_server", icon: "server" },
  { name: "Virtual Machine", slug: "virtual_machine", category: "virtual_machine", icon: "monitor" },
  { name: "Hypervisor", slug: "hypervisor", category: "hypervisor", icon: "layers" },
  { name: "vCenter", slug: "vcenter", category: "vcenter", icon: "cloud" },
  { name: "Datacenter", slug: "datacenter", category: "datacenter", icon: "building-2" },
  { name: "VMware Cluster", slug: "cluster", category: "cluster", icon: "layers" },
  { name: "Datastore", slug: "datastore", category: "datastore", icon: "hard-drive" },
  { name: "Storage System", slug: "storage_system", category: "storage_system", icon: "database" },
  { name: "Storage Pool", slug: "storage_pool", category: "storage_pool", icon: "database" },
  { name: "Storage Volume", slug: "storage_volume", category: "storage_volume", icon: "hard-drive" },
  { name: "Network Switch", slug: "network_switch", category: "network_switch", icon: "network" },
  { name: "Firewall", slug: "firewall", category: "firewall", icon: "shield" },
  { name: "Load Balancer", slug: "load_balancer", category: "load_balancer", icon: "git-branch" },
  { name: "Router", slug: "router", category: "router", icon: "router" },
  { name: "Backup Appliance", slug: "backup_appliance", category: "backup_appliance", icon: "hard-drive" },
  { name: "Kubernetes Cluster", slug: "kubernetes_cluster", category: "kubernetes_cluster", icon: "layers" },
  { name: "Kubernetes Node", slug: "kubernetes_node", category: "kubernetes_node", icon: "server" },
  { name: "Kubernetes Workload", slug: "kubernetes_workload", category: "kubernetes_workload", icon: "box" },
  { name: "Other Infrastructure Device", slug: "other", category: "other", icon: "box" },
];

const ENVIRONMENTS = [
  { name: "Production", slug: "production", color: "#dc2626", sortOrder: 1 },
  { name: "Staging", slug: "staging", color: "#d97706", sortOrder: 2 },
  { name: "UAT", slug: "uat", color: "#7c3aed", sortOrder: 3 },
  { name: "Development", slug: "development", color: "#2563eb", sortOrder: 4 },
  { name: "Disaster Recovery", slug: "dr", color: "#0891b2", sortOrder: 5 },
  { name: "Sandbox", slug: "sandbox", color: "#64748b", sortOrder: 6 },
];

const LOCATIONS = [
  { name: "Primary Datacenter", code: "DC1", siteType: "datacenter", city: "Singapore", country: "Singapore" },
  { name: "Secondary Datacenter", code: "DC2", siteType: "datacenter", city: "Jakarta", country: "Indonesia" },
  { name: "Head Office", code: "HQ", siteType: "office", city: "Singapore", country: "Singapore" },
];

const OPERATING_SYSTEMS = [
  { name: "Ubuntu", version: "24.04 LTS", family: "linux", vendor: "Canonical" },
  { name: "Ubuntu", version: "22.04 LTS", family: "linux", vendor: "Canonical" },
  { name: "Red Hat Enterprise Linux", version: "9.4", family: "linux", vendor: "Red Hat" },
  { name: "Windows Server", version: "2022", family: "windows", vendor: "Microsoft" },
  { name: "Windows Server", version: "2019", family: "windows", vendor: "Microsoft" },
  { name: "VMware ESXi", version: "8.0 U3", family: "unix", vendor: "Broadcom" },
];

const SYSTEM_SETTINGS = [
  {
    key: "assets.uniqueness",
    value: "assetTagOrSerial",
    description: "Identifiers used to detect duplicate assets (assetTag, serialNumber, hostname, assetTagOrSerial)",
  },
  {
    key: "discovery.allowOverwriteManualFields",
    value: false,
    description: "Allow discovery to overwrite fields that were last edited manually",
  },
  { key: "retention.archivedAssetsDays", value: 365, description: "Days an archived or deleted asset is retained before it can be purged" },
  { key: "retention.purgeEnabled", value: false, description: "Run the scheduled retention purge daily for soft-deleted assets" },
  { key: "discovery.staleDays", value: 30, description: "Days since the last successful discovery before a discovered asset is considered stale (1-3650)" },
  { key: "security.sessionIdleTimeoutMinutes", value: 60, description: "Minutes of inactivity before a browser session is signed out (5-1440)" },
];

async function seedIdentity(): Promise<void> {
  for (const permission of PERMISSIONS) {
    await prisma.permission.upsert({
      where: { key: permission.key },
      create: { key: permission.key, module: permission.module, action: permission.action, description: permission.description },
      update: { module: permission.module, action: permission.action, description: permission.description },
    });
  }

  const permissionRows = await prisma.permission.findMany();
  const permissionByKey = new Map(permissionRows.map((row) => [row.key, row.id]));

  for (const definition of ROLE_DEFINITIONS) {
    const role = await prisma.role.upsert({
      where: { slug: definition.slug },
      create: { name: definition.name, slug: definition.slug, description: definition.description, isSystem: true },
      update: { name: definition.name, description: definition.description, isSystem: true },
    });

    const desiredKeys = definition.slug === "administrator" ? ALL_PERMISSION_KEYS : definition.permissions;
    const desiredIds = desiredKeys
      .map((key) => permissionByKey.get(key))
      .filter((id): id is string => typeof id === "string");

    await prisma.rolePermission.deleteMany({ where: { roleId: role.id } });
    if (desiredIds.length > 0) {
      await prisma.rolePermission.createMany({
        data: desiredIds.map((permissionId) => ({ roleId: role.id, permissionId })),
        skipDuplicates: true,
      });
    }
  }

  for (const setting of SYSTEM_SETTINGS) {
    await prisma.systemSetting.upsert({
      where: { key: setting.key },
      create: { key: setting.key, value: setting.value, description: setting.description },
      update: { description: setting.description },
    });
  }

  console.log(`Seeded ${PERMISSIONS.length} permissions and ${ROLE_DEFINITIONS.length} roles`);
}

async function seedReferenceData(): Promise<void> {
  for (const [index, type] of ASSET_TYPES.entries()) {
    await prisma.assetType.upsert({
      where: { slug: type.slug },
      create: { name: type.name, slug: type.slug, category: type.category, icon: type.icon, isSystem: true, sortOrder: index },
      update: { name: type.name, category: type.category, icon: type.icon, sortOrder: index },
    });
  }

  for (const environment of ENVIRONMENTS) {
    await prisma.environment.upsert({
      where: { slug: environment.slug },
      create: { ...environment, isSystem: true },
      update: { name: environment.name, color: environment.color, sortOrder: environment.sortOrder },
    });
  }

  for (const location of LOCATIONS) {
    await prisma.location.upsert({
      where: { code: location.code },
      create: location,
      update: { name: location.name, siteType: location.siteType, city: location.city, country: location.country },
    });
  }

  for (const os of OPERATING_SYSTEMS) {
    await prisma.operatingSystem.upsert({
      where: { name_version: { name: os.name, version: os.version } },
      create: { ...os, isSystem: true },
      update: { vendor: os.vendor, family: os.family },
    });
  }

  console.log("Seeded reference data");
}

async function seedDemo(): Promise<void> {
  const existing = await prisma.asset.count();
  if (existing > 0) {
    console.log("Assets already exist — skipping demo inventory");
    return;
  }

  const [assetTypes, environments, locations, operatingSystems] = await Promise.all([
    prisma.assetType.findMany(),
    prisma.environment.findMany(),
    prisma.location.findMany(),
    prisma.operatingSystem.findMany(),
  ]);

  const typeBySlug = new Map(assetTypes.map((type) => [type.slug, type.id]));
  const envBySlug = new Map(environments.map((env) => [env.slug, env.id]));
  const locByCode = new Map(locations.map((loc) => [loc.code, loc.id]));
  const osByName = new Map(operatingSystems.map((os) => [`${os.name} ${os.version}`, os.id]));

  const production = envBySlug.get("production")!;
  const dc1 = locByCode.get("DC1")!;

  const manager = await prisma.virtualizationManager.create({
    data: {
      name: "vcenter-prod",
      endpoint: "https://vcenter-prod.dc1.example.com",
      version: "8.0.3",
      managementIp: "10.10.10.20",
      connectionStatus: "connected",
      lastSyncAt: new Date(),
    },
  });

  const datacenter = await prisma.datacenter.create({
    data: { managerId: manager.id, name: "DC1", moRefId: "datacenter-1" },
  });

  const cluster = await prisma.cluster.create({
    data: {
      datacenterId: datacenter.id,
      name: "PROD-CLUSTER-01",
      moRefId: "domain-c1",
      haEnabled: true,
      drsEnabled: true,
      cpuCores: 128,
      memoryMb: 1_048_576,
      hostCount: 2,
    },
  });

  const makeAsset = async (data: {
    hostname: string;
    displayName: string;
    typeSlug: string;
    manufacturer?: string;
    model?: string;
    serialNumber?: string;
    primaryIp?: string;
    managementIp?: string;
    osKey?: string;
    cpuModel?: string;
    cpuCores?: number;
    memoryMb?: number;
    diskBytes?: bigint;
    environmentId?: string | null;
    locationId?: string | null;
    ownerName?: string;
    ownerEmail?: string;
    businessApplication?: string;
    description?: string;
    status?: "active" | "maintenance" | "inactive";
    source?: "manual" | "vmware" | "storage_api" | "network_api";
    assetTag?: string;
  }) =>
    prisma.asset.create({
      data: {
        hostname: data.hostname,
        displayName: data.displayName,
        assetTypeId: typeBySlug.get(data.typeSlug)!,
        assetTag: data.assetTag ?? null,
        manufacturer: data.manufacturer ?? null,
        model: data.model ?? null,
        serialNumber: data.serialNumber ?? null,
        primaryIp: data.primaryIp ?? null,
        managementIp: data.managementIp ?? null,
        operatingSystemId: data.osKey ? (osByName.get(data.osKey) ?? null) : null,
        cpuModel: data.cpuModel ?? null,
        cpuCores: data.cpuCores ?? null,
        memoryMb: data.memoryMb ?? null,
        diskBytes: data.diskBytes ?? null,
        environmentId: data.environmentId ?? production,
        locationId: data.locationId ?? dc1,
        ownerName: data.ownerName ?? null,
        ownerEmail: data.ownerEmail ?? null,
        businessApplication: data.businessApplication ?? null,
        description: data.description ?? null,
        status: data.status ?? "active",
        source: data.source ?? "manual",
        lastDiscoveredAt: data.source && data.source !== "manual" ? new Date() : null,
      },
    });

  const esxi1 = await makeAsset({
    hostname: "esxi-prod-01.dc1.example.com",
    displayName: "ESXi Production 01",
    typeSlug: "hypervisor",
    manufacturer: "Dell",
    model: "PowerEdge R760",
    serialNumber: "ESXI-PROD-001",
    managementIp: "10.10.20.11",
    primaryIp: "10.10.20.11",
    osKey: "VMware ESXi 8.0 U3",
    cpuModel: "Intel Xeon Gold 6448Y",
    cpuCores: 64,
    memoryMb: 524_288,
    source: "vmware",
    assetTag: "AST-ESXI-001",
    ownerName: "Platform Engineering",
    ownerEmail: "platform@example.com",
  });

  const esxi2 = await makeAsset({
    hostname: "esxi-prod-02.dc1.example.com",
    displayName: "ESXi Production 02",
    typeSlug: "hypervisor",
    manufacturer: "Dell",
    model: "PowerEdge R760",
    serialNumber: "ESXI-PROD-002",
    managementIp: "10.10.20.12",
    primaryIp: "10.10.20.12",
    osKey: "VMware ESXi 8.0 U3",
    cpuModel: "Intel Xeon Gold 6448Y",
    cpuCores: 64,
    memoryMb: 524_288,
    source: "vmware",
    assetTag: "AST-ESXI-002",
    ownerName: "Platform Engineering",
    ownerEmail: "platform@example.com",
  });

  await prisma.hypervisor.createMany({
    data: [
      { assetId: esxi1.id, managerId: manager.id, clusterId: cluster.id, version: "8.0.3", buildNumber: "24022510", connectionState: "connected", cpuModel: "Intel Xeon Gold 6448Y", cpuCores: 64, memoryMb: 524_288, vmCount: 3, moRefId: "host-11", lastSyncAt: new Date() },
      { assetId: esxi2.id, managerId: manager.id, clusterId: cluster.id, version: "8.0.3", buildNumber: "24022510", connectionState: "connected", cpuModel: "Intel Xeon Gold 6448Y", cpuCores: 64, memoryMb: 524_288, vmCount: 2, moRefId: "host-12", lastSyncAt: new Date() },
    ],
  });

  const datastore1 = await prisma.datastore.create({
    data: {
      managerId: manager.id,
      clusterId: cluster.id,
      name: "DS-PROD-01",
      type: "VMFS",
      accessType: "Fibre Channel",
      capacityBytes: BigInt(10 * 1024 ** 4),
      usedBytes: BigInt(6 * 1024 ** 4),
      freeBytes: BigInt(4 * 1024 ** 4),
      usagePercent: 60,
      moRefId: "datastore-101",
      lastSyncAt: new Date(),
    },
  });

  const vm1 = await makeAsset({
    hostname: "vm-payroll-app01.dc1.example.com",
    displayName: "Payroll App Server 01",
    typeSlug: "virtual_machine",
    primaryIp: "10.10.30.21",
    osKey: "Ubuntu 24.04 LTS",
    cpuCores: 8,
    memoryMb: 16_384,
    diskBytes: BigInt(200 * 1024 ** 3),
    source: "vmware",
    assetTag: "AST-VM-001",
    ownerName: "Payroll Team",
    ownerEmail: "payroll-team@example.com",
    businessApplication: "PAYROLL",
  });

  const vm2 = await makeAsset({
    hostname: "vm-payroll-app02.dc1.example.com",
    displayName: "Payroll App Server 02",
    typeSlug: "virtual_machine",
    primaryIp: "10.10.30.22",
    osKey: "Ubuntu 24.04 LTS",
    cpuCores: 8,
    memoryMb: 16_384,
    diskBytes: BigInt(200 * 1024 ** 3),
    source: "vmware",
    assetTag: "AST-VM-002",
    ownerName: "Payroll Team",
    ownerEmail: "payroll-team@example.com",
    businessApplication: "PAYROLL",
  });

  const vm3 = await makeAsset({
    hostname: "vm-payroll-db01.dc1.example.com",
    displayName: "Payroll Database 01",
    typeSlug: "virtual_machine",
    primaryIp: "10.10.30.31",
    osKey: "Red Hat Enterprise Linux 9.4",
    cpuCores: 16,
    memoryMb: 65_536,
    diskBytes: BigInt(1024 ** 4),
    source: "vmware",
    assetTag: "AST-VM-003",
    ownerName: "Database Team",
    ownerEmail: "dba@example.com",
    businessApplication: "PAYROLL",
  });

  const vm4 = await makeAsset({
    hostname: "vm-portal-web01.dc1.example.com",
    displayName: "Customer Portal Web 01",
    typeSlug: "virtual_machine",
    primaryIp: "10.10.31.41",
    osKey: "Ubuntu 22.04 LTS",
    cpuCores: 4,
    memoryMb: 8_192,
    diskBytes: BigInt(100 * 1024 ** 3),
    status: "maintenance",
    source: "vmware",
    assetTag: "AST-VM-004",
    ownerName: "Digital Channels",
    ownerEmail: "digital@example.com",
    businessApplication: "CUSTPORTAL",
  });

  await prisma.virtualMachine.createMany({
    data: [
      { assetId: vm1.id, hypervisorId: (await prisma.hypervisor.findFirstOrThrow({ where: { assetId: esxi1.id } })).id, clusterId: cluster.id, managerId: manager.id, guestOs: "Ubuntu Linux (64-bit)", guestOsVersion: "24.04", powerState: "powered_on", vcpu: 8, memoryMb: 16_384, provisionedDiskBytes: BigInt(200 * 1024 ** 3), usedDiskBytes: BigInt(90 * 1024 ** 3), biosUuid: "bios-vm-001", instanceUuid: "inst-vm-001", moRefId: "vm-101", toolsStatus: "ok", lastSyncAt: new Date() },
      { assetId: vm2.id, hypervisorId: (await prisma.hypervisor.findFirstOrThrow({ where: { assetId: esxi1.id } })).id, clusterId: cluster.id, managerId: manager.id, guestOs: "Ubuntu Linux (64-bit)", guestOsVersion: "24.04", powerState: "powered_on", vcpu: 8, memoryMb: 16_384, provisionedDiskBytes: BigInt(200 * 1024 ** 3), usedDiskBytes: BigInt(88 * 1024 ** 3), biosUuid: "bios-vm-002", instanceUuid: "inst-vm-002", moRefId: "vm-102", toolsStatus: "ok", lastSyncAt: new Date() },
      { assetId: vm3.id, hypervisorId: (await prisma.hypervisor.findFirstOrThrow({ where: { assetId: esxi2.id } })).id, clusterId: cluster.id, managerId: manager.id, guestOs: "Red Hat Enterprise Linux 9 (64-bit)", guestOsVersion: "9.4", powerState: "powered_on", vcpu: 16, memoryMb: 65_536, provisionedDiskBytes: BigInt(1024 ** 4), usedDiskBytes: BigInt(640 * 1024 ** 3), biosUuid: "bios-vm-003", instanceUuid: "inst-vm-003", moRefId: "vm-103", toolsStatus: "ok", lastSyncAt: new Date() },
      { assetId: vm4.id, hypervisorId: (await prisma.hypervisor.findFirstOrThrow({ where: { assetId: esxi2.id } })).id, clusterId: cluster.id, managerId: manager.id, guestOs: "Ubuntu Linux (64-bit)", guestOsVersion: "22.04", powerState: "powered_on", vcpu: 4, memoryMb: 8_192, provisionedDiskBytes: BigInt(100 * 1024 ** 3), usedDiskBytes: BigInt(40 * 1024 ** 3), biosUuid: "bios-vm-004", instanceUuid: "inst-vm-004", moRefId: "vm-104", toolsStatus: "ok", lastSyncAt: new Date() },
    ],
  });

  const vms = await prisma.virtualMachine.findMany();
  const vmDatastoreRows = vms.map((vm) => ({ virtualMachineId: vm.id, datastoreId: datastore1.id, path: `[${datastore1.name}] ${vm.assetId}` }));
  await prisma.vMDataStore.createMany({ data: vmDatastoreRows });

  const backupServer = await makeAsset({
    hostname: "srv-backup01.dc1.example.com",
    displayName: "Backup Server 01",
    typeSlug: "physical_server",
    manufacturer: "Dell",
    model: "PowerEdge R650",
    serialNumber: "SRV-BKP-001",
    primaryIp: "10.10.20.51",
    managementIp: "10.10.20.51",
    osKey: "Windows Server 2022",
    cpuModel: "Intel Xeon Silver 4310",
    cpuCores: 24,
    memoryMb: 131_072,
    diskBytes: BigInt(8 * 1024 ** 4),
    assetTag: "AST-SRV-001",
    ownerName: "Backup Operations",
    ownerEmail: "backup-ops@example.com",
    status: "maintenance",
  });
  await prisma.serverDetail.create({
    data: { assetId: backupServer.id, formFactor: "2U Rack", cpuSockets: 2, cpuCores: 24, cpuThreads: 48, memoryMb: 131_072, diskBytes: BigInt(8 * 1024 ** 4), raidController: "PERC H755", biosVersion: "2.19.1", iloType: "iDRAC9", iloIp: "10.10.99.51", powerState: "powered_on" },
  });

  const switch1 = await makeAsset({
    hostname: "sw-core-01.dc1.example.com",
    displayName: "Core Switch 01",
    typeSlug: "network_switch",
    manufacturer: "Cisco",
    model: "Nexus 93180YC-FX",
    serialNumber: "NET-SW-001",
    managementIp: "10.10.10.2",
    primaryIp: "10.10.10.2",
    source: "network_api",
    assetTag: "AST-NET-001",
    ownerName: "Network Team",
    ownerEmail: "network@example.com",
  });
  await prisma.networkDevice.create({
    data: { assetId: switch1.id, hostname: switch1.hostname, managementIp: "10.10.10.2", vendor: "Cisco", model: "Nexus 93180YC-FX", serialNumber: "NET-SW-001", firmware: "10.4(3)", deviceRole: "switch", portCount: 48, osVersion: "NX-OS 10.4", environmentId: production, locationId: dc1 },
  });

  const firewall1 = await makeAsset({
    hostname: "fw-edge-01.dc1.example.com",
    displayName: "Edge Firewall 01",
    typeSlug: "firewall",
    manufacturer: "Fortinet",
    model: "FortiGate 600F",
    serialNumber: "FW-EDGE-001",
    managementIp: "10.10.10.1",
    primaryIp: "10.10.10.1",
    source: "network_api",
    assetTag: "AST-NET-002",
    ownerName: "Network Team",
    ownerEmail: "network@example.com",
  });
  await prisma.networkDevice.create({
    data: { assetId: firewall1.id, hostname: firewall1.hostname, managementIp: "10.10.10.1", vendor: "Fortinet", model: "FortiGate 600F", serialNumber: "FW-EDGE-001", firmware: "7.4.4", deviceRole: "firewall", portCount: 16, osVersion: "FortiOS 7.4", environmentId: production, locationId: dc1 },
  });

  const powerstore = await makeAsset({
    hostname: "stor-powerstore-01.dc1.example.com",
    displayName: "PowerStore 5000T",
    typeSlug: "storage_system",
    manufacturer: "Dell",
    model: "PowerStore 5000T",
    serialNumber: "STG-PST-001",
    managementIp: "10.10.40.10",
    primaryIp: "10.10.40.10",
    source: "storage_api",
    assetTag: "AST-STG-001",
    ownerName: "Storage Team",
    ownerEmail: "storage@example.com",
  });
  const storageSystem = await prisma.storageSystem.create({
    data: {
      assetId: powerstore.id,
      name: "PowerStore 5000T",
      vendor: "Dell",
      model: "PowerStore 5000T",
      serialNumber: "STG-PST-001",
      managementIp: "10.10.40.10",
      firmwareVersion: "4.0.1.0",
      environmentId: production,
      locationId: dc1,
      totalBytes: BigInt(50 * 1024 ** 4),
      usedBytes: BigInt(32 * 1024 ** 4),
      freeBytes: BigInt(18 * 1024 ** 4),
      usagePercent: 64,
      healthStatus: "healthy",
      adapter: "powerstore",
      lastSyncAt: new Date(),
      description: "Primary production block storage",
    },
  });
  const pool1 = await prisma.storagePool.create({
    data: { storageSystemId: storageSystem.id, name: "POOL-PROD-01", externalId: "pool-1", poolType: "Dynamic", totalBytes: BigInt(50 * 1024 ** 4), usedBytes: BigInt(32 * 1024 ** 4), freeBytes: BigInt(18 * 1024 ** 4), usagePercent: 64, healthStatus: "healthy" },
  });
  await prisma.storageVolume.create({
    data: { storageSystemId: storageSystem.id, storagePoolId: pool1.id, name: "VOL-PAYROLL-DATA", volumeId: "vol-1", externalId: "vol-1", capacityBytes: BigInt(2 * 1024 ** 4), usedBytes: BigInt(1_200 * 1024 ** 3), lunId: "1", provisioningType: "thin", hostMappingStatus: "mapped", mappings: { create: { hostName: "esxi-prod-01.dc1.example.com", protocol: "FC", lunId: "1" } } },
  });
  await prisma.storageVolume.create({
    data: { storageSystemId: storageSystem.id, storagePoolId: pool1.id, name: "VOL-PORTAL-DATA", volumeId: "vol-2", externalId: "vol-2", capacityBytes: BigInt(1024 ** 4), usedBytes: BigInt(500 * 1024 ** 3), lunId: "2", provisioningType: "thin", hostMappingStatus: "mapped", mappings: { create: { hostName: "esxi-prod-02.dc1.example.com", protocol: "FC", lunId: "2" } } },
  });

  const dd = await makeAsset({
    hostname: "stor-dd-01.dc1.example.com",
    displayName: "PowerProtect DD3300",
    typeSlug: "backup_appliance",
    manufacturer: "Dell",
    model: "PowerProtect DD3300",
    serialNumber: "STG-DD-001",
    managementIp: "10.10.40.20",
    primaryIp: "10.10.40.20",
    source: "storage_api",
    assetTag: "AST-STG-002",
    ownerName: "Backup Operations",
    ownerEmail: "backup-ops@example.com",
  });
  const ddSystem = await prisma.storageSystem.create({
    data: {
      assetId: dd.id,
      name: "PowerProtect DD3300",
      vendor: "Dell",
      model: "PowerProtect DD3300",
      serialNumber: "STG-DD-001",
      managementIp: "10.10.40.20",
      firmwareVersion: "7.10.1.0",
      environmentId: production,
      locationId: dc1,
      totalBytes: BigInt(32 * 1024 ** 4),
      usedBytes: BigInt(21 * 1024 ** 4),
      freeBytes: BigInt(11 * 1024 ** 4),
      usagePercent: 65.6,
      physicalTotalBytes: BigInt(32 * 1024 ** 4),
      physicalUsedBytes: BigInt(21 * 1024 ** 4),
      healthStatus: "warning",
      adapter: "powerprotect",
      lastSyncAt: new Date(),
      description: "Backup and recovery appliance",
    },
  });

  for (let day = 4; day >= 0; day -= 1) {
    const capturedAt = new Date(Date.now() - day * 86_400_000);
    await prisma.capacitySnapshot.createMany({
      data: [
        { entityType: "storage_system", entityId: storageSystem.id, totalBytes: BigInt(50 * 1024 ** 4), usedBytes: BigInt((30 + (4 - day)) * 1024 ** 4), freeBytes: BigInt((20 - (4 - day)) * 1024 ** 4), usagePercent: 60 + (4 - day) * 1, capturedAt },
        { entityType: "storage_system", entityId: ddSystem.id, totalBytes: BigInt(32 * 1024 ** 4), usedBytes: BigInt((19 + (4 - day)) * 1024 ** 4), freeBytes: BigInt((13 - (4 - day)) * 1024 ** 4), usagePercent: 59.4 + (4 - day) * 1.5, capturedAt },
        { entityType: "datastore", entityId: datastore1.id, totalBytes: BigInt(10 * 1024 ** 4), usedBytes: BigInt((5_600 + (4 - day) * 100) * 1024 ** 3), freeBytes: BigInt((4_400 - (4 - day) * 100) * 1024 ** 3), usagePercent: 56 + (4 - day), capturedAt },
      ],
    });
  }

  const payroll = await prisma.application.create({
    data: {
      name: "Payroll", code: "PAYROLL", description: "Monthly payroll processing and statutory reporting.", category: "Business", environmentId: production, businessOwner: "Finance Director", technicalOwner: "Payroll Team", ownerEmail: "payroll-team@example.com", ownerPhone: "+65 6000 1000", criticality: "critical", productionUrl: "https://payroll.example.com", uatUrl: "https://payroll-uat.example.com", status: "active",
    },
  });
  const portal = await prisma.application.create({
    data: {
      name: "Customer Portal", code: "CUSTPORTAL", description: "Self-service portal for enterprise customers.", category: "Customer Facing", environmentId: production, businessOwner: "Head of Digital", technicalOwner: "Digital Channels", ownerEmail: "digital@example.com", criticality: "high", productionUrl: "https://portal.example.com", status: "active",
    },
  });
  const dwh = await prisma.application.create({
    data: {
      name: "Data Warehouse", code: "DWH", description: "Central analytical data platform.", category: "Analytics", environmentId: production, businessOwner: "Head of Data", technicalOwner: "Data Platform", ownerEmail: "data@example.com", criticality: "critical", status: "active",
    },
  });

  await prisma.applicationServer.createMany({
    data: [
      { applicationId: payroll.id, assetId: vm1.id, role: "app" },
      { applicationId: payroll.id, assetId: vm2.id, role: "app" },
      { applicationId: payroll.id, assetId: vm3.id, role: "database" },
      { applicationId: portal.id, assetId: vm4.id, role: "web" },
      { applicationId: dwh.id, assetId: vm3.id, role: "warehouse" },
    ],
  });
  await prisma.applicationURL.createMany({
    data: [
      { applicationId: payroll.id, url: "https://payroll.example.com", label: "Production", type: "production", isPrimary: true },
      { applicationId: portal.id, url: "https://portal.example.com", label: "Production", type: "production", isPrimary: true },
    ],
  });
  await prisma.applicationDependency.create({
    data: { applicationId: payroll.id, dependsOnApplicationId: dwh.id, dependencyType: "depends_on", criticality: "high", verified: true },
  });
  await prisma.applicationDependency.create({
    data: { applicationId: portal.id, dependsOnApplicationId: payroll.id, dependencyType: "depends_on", criticality: "medium", verified: false },
  });

  const [sshService, nginxService, postgresService] = await Promise.all([
    prisma.service.upsert({ where: { name_version: { name: "OpenSSH", version: "9.6" } }, create: { name: "OpenSSH", displayName: "Secure Shell", serviceType: "daemon", vendor: "OpenBSD", version: "9.6" }, update: {} }),
    prisma.service.upsert({ where: { name_version: { name: "nginx", version: "1.26" } }, create: { name: "nginx", displayName: "Nginx Web Server", serviceType: "web", vendor: "F5", version: "1.26" }, update: {} }),
    prisma.service.upsert({ where: { name_version: { name: "PostgreSQL", version: "16" } }, create: { name: "PostgreSQL", displayName: "PostgreSQL Database", serviceType: "database", vendor: "PostgreSQL", version: "16" }, update: {} }),
  ]);

  const vmAssetIds = [vm1.id, vm2.id, vm4.id];
  for (const assetId of vmAssetIds) {
    await prisma.assetService.create({ data: { assetId, serviceId: sshService.id, startupType: "automatic", runningStatus: "running", processName: "sshd", version: "9.6", source: "ansible", lastDiscoveredAt: new Date() } });
  }
  await prisma.assetService.create({ data: { assetId: vm1.id, serviceId: nginxService.id, startupType: "automatic", runningStatus: "running", processName: "nginx", version: "1.26", source: "ansible", lastDiscoveredAt: new Date() } });
  await prisma.assetService.create({ data: { assetId: vm3.id, serviceId: postgresService.id, startupType: "automatic", runningStatus: "running", processName: "postgres", version: "16.3", source: "ansible", lastDiscoveredAt: new Date() } });

  await prisma.port.createMany({
    data: [
      { assetId: vm1.id, portNumber: 443, protocol: "tcp", listeningStatus: "listening", processName: "nginx", serviceName: "https", bindAddress: "0.0.0.0", source: "ansible", lastDiscoveredAt: new Date() },
      { assetId: vm1.id, portNumber: 22, protocol: "tcp", listeningStatus: "listening", processName: "sshd", serviceName: "ssh", bindAddress: "0.0.0.0", source: "ansible", lastDiscoveredAt: new Date() },
      { assetId: vm3.id, portNumber: 5432, protocol: "tcp", listeningStatus: "listening", processName: "postgres", serviceName: "postgresql", bindAddress: "10.10.30.31", source: "ansible", lastDiscoveredAt: new Date() },
      { assetId: vm3.id, portNumber: 22, protocol: "tcp", listeningStatus: "listening", processName: "sshd", serviceName: "ssh", bindAddress: "0.0.0.0", source: "ansible", lastDiscoveredAt: new Date() },
      { assetId: firewall1.id, portNumber: 443, protocol: "tcp", listeningStatus: "unknown", serviceName: "https-inbound", bindAddress: "0.0.0.0", source: "manual", isFirewallRule: true, description: "Allow inbound HTTPS to portal" },
    ],
  });

  await prisma.webService.createMany({
    data: [
      { name: "Payroll Portal", applicationId: payroll.id, assetId: vm1.id, url: "https://payroll.example.com", protocol: "https", port: 443, path: "/", authType: "SAML", environmentId: production, status: "active" },
      { name: "Customer Portal", applicationId: portal.id, assetId: vm4.id, url: "https://portal.example.com", protocol: "https", port: 443, path: "/", authType: "OIDC", environmentId: production, status: "active" },
    ],
  });

  await prisma.assetRelationship.createMany({
    data: [
      { sourceAssetId: vm1.id, targetAssetId: esxi1.id, type: "runs_on", verified: true },
      { sourceAssetId: vm2.id, targetAssetId: esxi1.id, type: "runs_on", verified: true },
      { sourceAssetId: vm3.id, targetAssetId: esxi2.id, type: "runs_on", verified: true },
      { sourceAssetId: vm4.id, targetAssetId: esxi2.id, type: "runs_on", verified: true },
      { sourceAssetId: esxi1.id, targetAssetId: powerstore.id, type: "uses_storage_from", verified: true },
      { sourceAssetId: esxi2.id, targetAssetId: powerstore.id, type: "uses_storage_from", verified: true },
      { sourceAssetId: backupServer.id, targetAssetId: dd.id, type: "connected_to", verified: true },
      { sourceAssetId: switch1.id, targetAssetId: firewall1.id, type: "connected_to", verified: true, source: "network_api" },
      { sourceAssetId: vm4.id, targetAssetId: firewall1.id, type: "communicates_with", verified: false, source: "network_api", confidence: 60 },
    ],
  });

  await prisma.networkInterface.createMany({
    data: [
      { assetId: switch1.id, name: "Ethernet1/1", type: "ethernet", macAddress: "00:1B:44:11:3A:B7", ipAddress: null, status: "up", speedMbps: 10_000 },
      { assetId: firewall1.id, name: "port1", type: "ethernet", macAddress: "00:09:0F:AA:00:01", ipAddress: "10.10.10.1", status: "up", speedMbps: 10_000 },
      { assetId: vm1.id, name: "ens192", type: "ethernet", macAddress: "00:50:56:9A:00:01", ipAddress: "10.10.30.21", status: "up", speedMbps: 10_000 },
      { assetId: vm2.id, name: "ens192", type: "ethernet", macAddress: "00:50:56:9A:00:02", ipAddress: "10.10.30.22", status: "up", speedMbps: 10_000 },
      { assetId: vm3.id, name: "ens192", type: "ethernet", macAddress: "00:50:56:9A:00:03", ipAddress: "10.10.30.31", status: "up", speedMbps: 10_000 },
    ],
  });

  const vlan30 = await prisma.vLAN.create({ data: { vlanId: 30, name: "PROD-APP", description: "Production application servers", environmentId: production } });
  const vlan10 = await prisma.vLAN.create({ data: { vlanId: 10, name: "PROD-MGMT", description: "Management network", environmentId: production } });
  const subnet30 = await prisma.subnet.create({ data: { cidr: "10.10.30.0/24", name: "PROD-APP-30", gateway: "10.10.30.1", vlanId: vlan30.id, environmentId: production, networkAddress: "10.10.30.0", broadcast: "10.10.30.255", prefixLength: 24 } });
  const subnet10 = await prisma.subnet.create({ data: { cidr: "10.10.10.0/24", name: "PROD-MGMT-10", gateway: "10.10.10.1", vlanId: vlan10.id, environmentId: production, networkAddress: "10.10.10.0", broadcast: "10.10.10.255", prefixLength: 24 } });

  await prisma.iPAddress.createMany({
    data: [
      { address: "10.10.30.21", subnetId: subnet30.id, vlanId: vlan30.id, environmentId: production, assetId: vm1.id, assignmentStatus: "assigned", hostname: vm1.hostname },
      { address: "10.10.30.22", subnetId: subnet30.id, vlanId: vlan30.id, environmentId: production, assetId: vm2.id, assignmentStatus: "assigned", hostname: vm2.hostname },
      { address: "10.10.30.31", subnetId: subnet30.id, vlanId: vlan30.id, environmentId: production, assetId: vm3.id, assignmentStatus: "assigned", hostname: vm3.hostname },
      { address: "10.10.30.40", subnetId: subnet30.id, vlanId: vlan30.id, environmentId: production, assignmentStatus: "available" },
      { address: "10.10.10.1", subnetId: subnet10.id, vlanId: vlan10.id, environmentId: production, assetId: firewall1.id, assignmentStatus: "assigned", hostname: firewall1.hostname },
    ],
  });

  await prisma.maintenanceRecord.createMany({
    data: [
      { assetId: backupServer.id, title: "Quarterly firmware upgrade", description: "Upgrade iDRAC and BIOS firmware to the latest validated release.", type: "preventive", startTime: new Date(Date.now() - 7 * 86_400_000), endTime: new Date(Date.now() - 7 * 86_400_000 + 3_600_000), performedBy: "Backup Operations", result: "success", remarks: "Completed without downtime." },
      { assetId: vm4.id, title: "Apply OS security patches", description: "Monthly patch cycle for the customer portal web tier.", type: "preventive", startTime: new Date(Date.now() + 3 * 86_400_000), performedBy: "Digital Channels", result: "pending" },
    ],
  });

  const doc = await prisma.document.create({
    data: {
      title: "Payroll application recovery runbook",
      slug: "payroll-application-recovery-runbook",
      category: "recovery_procedure",
      content: "# Payroll recovery runbook\n\n1. Confirm the outage scope in the monitoring console.\n2. Verify database replication lag on `vm-payroll-db01`.\n3. Promote the standby if lag exceeds 5 minutes.\n4. Restart the application tier in sequence.\n5. Validate payroll batch processing before closing the incident.",
      tags: ["payroll", "recovery", "runbook"],
      relatedAssetId: vm1.id,
      environmentId: production,
      isPublic: true,
    },
  });
  await prisma.documentVersion.create({
    data: { documentId: doc.id, version: 1, title: doc.title, content: doc.content, changeNote: "Initial version", createdAt: doc.createdAt },
  });
  await prisma.document.create({
    data: {
      title: "Core switch maintenance procedure",
      slug: "core-switch-maintenance-procedure",
      category: "maintenance_procedure",
      content: "# Core switch maintenance\n\n- Take a configuration backup before any change.\n- Schedule changes inside the approved window.\n- Validate redundant paths before reloading a member switch.",
      tags: ["network", "switch", "procedure"],
      relatedAssetId: switch1.id,
      environmentId: production,
    },
  });

  const job = await prisma.discoveryJob.create({
    data: {
      source: "vmware",
      integrationId: null,
      status: "completed",
      mode: "full",
      startedAt: new Date(Date.now() - 3_600_000),
      finishedAt: new Date(Date.now() - 3_400_000),
      discoveredCount: 9,
      createdCount: 6,
      updatedCount: 3,
      skippedCount: 0,
      errorCount: 0,
      summary: { manager: "vcenter-prod", clusters: 1, hosts: 2, vms: 4, datastores: 1 },
    },
  });
  await prisma.discoveryResult.createMany({
    data: [
      { jobId: job.id, entityType: "hypervisor", externalId: "host-11", action: "updated", assetId: esxi1.id, message: "Connection state refreshed" },
      { jobId: job.id, entityType: "virtual_machine", externalId: "vm-101", action: "updated", assetId: vm1.id, message: "Power state unchanged" },
      { jobId: job.id, entityType: "virtual_machine", externalId: "vm-104", action: "updated", assetId: vm4.id, message: "Guest tools status refreshed" },
    ],
  });
  await prisma.discoveryJob.create({
    data: {
      source: "storage_api",
      status: "failed",
      mode: "full",
      startedAt: new Date(Date.now() - 86_400_000),
      finishedAt: new Date(Date.now() - 86_400_000 + 30_000),
      discoveredCount: 0,
      errorCount: 1,
      errorDetails: [{ message: "Connection timed out after 30s", target: "10.10.40.20" }],
      summary: { adapter: "powerprotect" },
    },
  });

  await prisma.notification.create({
    data: { type: "system", level: "info", title: "Welcome to Infra Inventory System", message: "Demo inventory loaded. Explore assets, applications and storage to see the CMDB in action.", link: "/dashboard" },
  });

  console.log("Seeded demo inventory");
}

async function main(): Promise<void> {
  await seedIdentity();
  await seedReferenceData();
  if (process.env.SEED_DEMO === "true") {
    await seedDemo();
  } else {
    console.log("SEED_DEMO is not enabled — demo inventory skipped");
  }
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
