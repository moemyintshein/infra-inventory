import type { AssetSource, AssetStatus, Integration, IntegrationType, JobMode } from "@prisma/client";
import type { Logger } from "pino";

export interface DiscoveryCredentials {
  username: string | null;
  secret: string;
  type: string;
}

export interface DiscoveryContext {
  job: { id: string; mode: JobMode };
  integration: Integration;
  credential: DiscoveryCredentials | null;
  signal: AbortSignal;
  logger: Logger;
  /** Providers should call this between pages/objects so cancellation is responsive. */
  isCancelled: () => Promise<boolean>;
}

export interface DiscoveredOperatingSystem {
  name: string;
  version: string;
  family?: "linux" | "windows" | "unix" | "other";
  vendor?: string | null;
}

export interface DiscoveredServerDetail {
  formFactor?: string | null;
  cpuSockets?: number | null;
  cpuThreads?: number | null;
  raidController?: string | null;
  biosVersion?: string | null;
  iloType?: string | null;
  iloIp?: string | null;
  powerState?: string | null;
}

export interface DiscoveredInterface {
  name: string;
  type?: "ethernet" | "fibre_channel" | "vlan" | "loopback" | "bond" | "bridge" | "virtual" | "other";
  macAddress?: string | null;
  ipAddress?: string | null;
  speedMbps?: number | null;
  status?: "up" | "down" | "disabled" | "unknown";
  isPhysical?: boolean;
  description?: string | null;
}

export interface DiscoveredIpAddress {
  address: string;
  subnetCidr?: string | null;
  gateway?: string | null;
  vlanId?: number | null;
  hostname?: string | null;
  dnsName?: string | null;
  interfaceName?: string | null;
  notes?: string | null;
}

export interface DiscoveredService {
  name: string;
  displayName?: string | null;
  serviceType?: string | null;
  vendor?: string | null;
  version?: string | null;
  description?: string | null;
  startupType?: "automatic" | "automatic_delayed" | "manual" | "disabled" | "unknown";
  runningStatus?: "running" | "stopped" | "failed" | "unknown";
  processName?: string | null;
}

export interface DiscoveredPort {
  portNumber: number;
  protocol?: "tcp" | "udp";
  listeningStatus?: "listening" | "not_listening" | "unknown";
  processName?: string | null;
  serviceName?: string | null;
  bindAddress?: string | null;
  description?: string | null;
}

export interface DiscoveredAssetFields {
  assetTag?: string | null;
  displayName?: string | null;
  manufacturer?: string | null;
  model?: string | null;
  serialNumber?: string | null;
  managementIp?: string | null;
  primaryIp?: string | null;
  osVersion?: string | null;
  cpuModel?: string | null;
  cpuCores?: number | null;
  memoryMb?: number | null;
  diskBytes?: number | null;
  environmentName?: string | null;
  locationCode?: string | null;
  datacenter?: string | null;
  rackUnit?: string | null;
  ownerName?: string | null;
  ownerEmail?: string | null;
  ownerPhone?: string | null;
  businessApplication?: string | null;
  description?: string | null;
  status?: AssetStatus;
}

export interface DiscoveredVmwareManager {
  externalId: string;
  name: string;
  endpoint: string;
  version?: string | null;
  managementIp?: string | null;
}

export interface DiscoveredDatacenter {
  externalId: string;
  name: string;
}

export interface DiscoveredCluster {
  externalId: string;
  name: string;
  datacenterExternalId?: string | null;
  haEnabled?: boolean;
  drsEnabled?: boolean;
  cpuCores?: number | null;
  memoryMb?: number | null;
  hostCount?: number | null;
}

export interface DiscoveredHypervisor {
  externalId: string;
  hostname: string;
  clusterExternalId?: string | null;
  version?: string | null;
  buildNumber?: string | null;
  connectionState?: "connected" | "disconnected" | "not_responding" | "unknown";
  cpuModel?: string | null;
  cpuCores?: number | null;
  memoryMb?: number | null;
  vmCount?: number | null;
}

export interface DiscoveredVirtualMachine {
  externalId: string;
  name: string;
  hypervisorExternalId?: string | null;
  clusterExternalId?: string | null;
  guestOs?: string | null;
  guestOsVersion?: string | null;
  powerState?: "powered_on" | "powered_off" | "suspended" | "unknown";
  vcpu?: number | null;
  memoryMb?: number | null;
  provisionedDiskBytes?: number | null;
  usedDiskBytes?: number | null;
  biosUuid?: string | null;
  instanceUuid?: string | null;
  toolsStatus?: string | null;
  datastoreExternalIds?: string[];
}

export interface DiscoveredDatastore {
  externalId: string;
  name: string;
  type?: string | null;
  accessType?: string | null;
  capacityBytes?: number | null;
  usedBytes?: number | null;
  freeBytes?: number | null;
  usagePercent?: number | null;
  clusterExternalId?: string | null;
}

export interface DiscoveredVmware {
  /** Which VMware table the current discovered record represents. */
  entity?: "vcenter" | "datacenter" | "cluster" | "datastore" | "hypervisor" | "virtual_machine";
  manager: DiscoveredVmwareManager;
  datacenter?: DiscoveredDatacenter;
  cluster?: DiscoveredCluster;
  hypervisor?: DiscoveredHypervisor;
  virtualMachine?: DiscoveredVirtualMachine;
  datastore?: DiscoveredDatastore;
}

export interface DiscoveredKubernetesCluster {
  externalId: string;
  name: string;
  endpoint: string;
  version?: string | null;
  managementIp?: string | null;
}

export interface DiscoveredKubernetesNode {
  externalId: string;
  name: string;
  status?: string | null;
  roles?: string[];
  version?: string | null;
  osImage?: string | null;
  containerRuntime?: string | null;
  internalIp?: string | null;
  externalIp?: string | null;
  cpuCapacityCores?: number | null;
  memoryCapacityMb?: number | null;
  podCapacity?: number | null;
  podCount?: number | null;
}

export interface DiscoveredKubernetesWorkload {
  externalId: string;
  kind: "Deployment" | "StatefulSet" | "DaemonSet" | string;
  namespace: string;
  name: string;
  status?: string | null;
  replicasDesired?: number | null;
  replicasReady?: number | null;
  replicasAvailable?: number | null;
  images?: string[];
}

export interface DiscoveredKubernetesNamespace {
  name: string;
  status?: string | null;
  labels?: Record<string, string>;
  workloadCount?: number | null;
  podCount?: number | null;
}

export interface DiscoveredKubernetesPod {
  externalId: string;
  namespace: string;
  name: string;
  nodeName?: string | null;
  workloadExternalId?: string | null;
  phase?: string | null;
  qosClass?: string | null;
  podIp?: string | null;
  hostIp?: string | null;
  restartCount?: number | null;
  containerCount?: number | null;
  images?: string[];
  cpuRequestMillicores?: number | null;
  memoryRequestMb?: number | null;
  cpuLimitMillicores?: number | null;
  memoryLimitMb?: number | null;
  startedAt?: Date | null;
}

export interface DiscoveredKubernetesService {
  namespace: string;
  name: string;
  type?: string | null;
  clusterIp?: string | null;
  externalIps?: string[];
  selector?: Record<string, string>;
  ports?: Array<{ name?: string | null; port?: number | null; targetPort?: string | number | null; protocol?: string | null; nodePort?: number | null }>;
}

export interface DiscoveredKubernetesIngress {
  namespace: string;
  name: string;
  className?: string | null;
  hosts?: string[];
  tls?: Array<{ hosts?: string[]; secretName?: string | null }>;
}

export interface DiscoveredKubernetesPersistentVolume {
  name: string;
  capacityBytes?: number | null;
  accessModes?: string[];
  reclaimPolicy?: string | null;
  status?: string | null;
  storageClass?: string | null;
  claimNamespace?: string | null;
  claimName?: string | null;
}

export interface DiscoveredKubernetesPersistentVolumeClaim {
  namespace: string;
  name: string;
  status?: string | null;
  volumeName?: string | null;
  capacityBytes?: number | null;
  accessModes?: string[];
  storageClass?: string | null;
}

export interface DiscoveredKubernetes {
  /** Which Kubernetes table the current discovered record represents. */
  entity:
    | "cluster"
    | "node"
    | "workload"
    | "namespace"
    | "pod"
    | "service"
    | "ingress"
    | "persistent_volume"
    | "persistent_volume_claim";
  cluster: DiscoveredKubernetesCluster;
  node?: DiscoveredKubernetesNode;
  workload?: DiscoveredKubernetesWorkload;
  namespace?: DiscoveredKubernetesNamespace;
  pod?: DiscoveredKubernetesPod;
  service?: DiscoveredKubernetesService;
  ingress?: DiscoveredKubernetesIngress;
  persistentVolume?: DiscoveredKubernetesPersistentVolume;
  persistentVolumeClaim?: DiscoveredKubernetesPersistentVolumeClaim;
  /** Full module snapshot, attached to the cluster record so high-churn objects
   *  are persisted in one transaction instead of one asset per pod. */
  namespaces?: DiscoveredKubernetesNamespace[];
  /** Full node and workload lists, used to remove records deleted in the cluster. */
  nodes?: DiscoveredKubernetesNode[];
  workloads?: DiscoveredKubernetesWorkload[];
  pods?: DiscoveredKubernetesPod[];
  services?: DiscoveredKubernetesService[];
  ingresses?: DiscoveredKubernetesIngress[];
  persistentVolumes?: DiscoveredKubernetesPersistentVolume[];
  persistentVolumeClaims?: DiscoveredKubernetesPersistentVolumeClaim[];
}

export interface DiscoveredStoragePool {
  externalId?: string | null;
  name: string;
  poolType?: string | null;
  totalBytes?: number | null;
  usedBytes?: number | null;
  freeBytes?: number | null;
  healthStatus?: "unknown" | "healthy" | "warning" | "critical";
}

export interface DiscoveredStorageMapping {
  hostName: string;
  hostId?: string | null;
  protocol?: string | null;
  lunId?: string | null;
}

export interface DiscoveredStorageVolume {
  externalId?: string | null;
  name: string;
  poolName?: string | null;
  capacityBytes?: number | null;
  usedBytes?: number | null;
  lunId?: string | null;
  provisioningType?: string | null;
  hostMappingStatus?: string | null;
  mappings?: DiscoveredStorageMapping[];
}

export interface DiscoveredStorageSystem {
  externalId?: string | null;
  name: string;
  vendor: string;
  model?: string | null;
  serialNumber?: string | null;
  managementIp?: string | null;
  firmwareVersion?: string | null;
  environmentName?: string | null;
  locationCode?: string | null;
  totalBytes?: number | null;
  usedBytes?: number | null;
  freeBytes?: number | null;
  physicalTotalBytes?: number | null;
  physicalUsedBytes?: number | null;
  healthStatus?: "unknown" | "healthy" | "warning" | "critical";
  adapter?: "powerstore" | "unity" | "powerprotect" | "generic_san" | "nas" | "other";
  description?: string | null;
  pools?: DiscoveredStoragePool[];
  volumes?: DiscoveredStorageVolume[];
}

export interface DiscoveredNetworkInterface {
  name: string;
  type?: "ethernet" | "fibre_channel" | "vlan" | "loopback" | "bond" | "bridge" | "virtual" | "other";
  macAddress?: string | null;
  ipAddress?: string | null;
  vlanId?: number | null;
  speedMbps?: number | null;
  status?: "up" | "down" | "disabled" | "unknown";
  isPhysical?: boolean;
  description?: string | null;
}

export interface DiscoveredVlan {
  vlanId: number;
  name: string;
  description?: string | null;
}

export interface DiscoveredNetworkDevice {
  hostname: string;
  managementIp?: string | null;
  vendor?: string | null;
  model?: string | null;
  serialNumber?: string | null;
  firmware?: string | null;
  deviceRole?: "switch" | "router" | "firewall" | "load_balancer" | "other";
  osVersion?: string | null;
  environmentName?: string | null;
  locationCode?: string | null;
  description?: string | null;
  interfaces?: DiscoveredNetworkInterface[];
  vlans?: DiscoveredVlan[];
}

export interface DiscoveredHost {
  /** Stable external identifier used for idempotent matching (MoRef, BIOS UUID, serial, hostname…). */
  externalId: string;
  /** Omit for records that are not asset-backed, such as VMware datastores. */
  assetTypeSlug?: string;
  hostname: string;
  source?: AssetSource;
  fields: DiscoveredAssetFields;
  operatingSystem?: DiscoveredOperatingSystem;
  serverDetail?: DiscoveredServerDetail;
  interfaces?: DiscoveredInterface[];
  ipAddresses?: DiscoveredIpAddress[];
  services?: DiscoveredService[];
  ports?: DiscoveredPort[];
  vmware?: DiscoveredVmware;
  kubernetes?: DiscoveredKubernetes;
  storage?: DiscoveredStorageSystem;
  network?: DiscoveredNetworkDevice;
}

export interface DiscoveryProvider {
  readonly type: IntegrationType;
  /** Validates provider-specific integration config before a job is queued. */
  validate(integration: Integration): void;
  discover(context: DiscoveryContext): Promise<DiscoveredHost[]>;
}
