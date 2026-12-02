import { z } from "zod";
import { CONNECTION_STATES } from "../enums";
import { nullableUuid, optionalInt, optionalIp, optionalText } from "../fields";

/**
 * Manual Kubernetes inventory entry.
 *
 * Cluster, node and workload records are asset-backed and can be entered
 * manually. Namespaces, pods, services, ingresses and persistent storage are
 * populated by discovery and are intentionally not editable through the API.
 */

const name = (max = 253) => z.string().trim().min(1, "Name is required").max(max);

export const KUBERNETES_WORKLOAD_KINDS = ["Deployment", "StatefulSet", "DaemonSet"] as const;
export type KubernetesWorkloadKind = (typeof KUBERNETES_WORKLOAD_KINDS)[number];

const assetFields = {
  assetId: nullableUuid,
  hostname: optionalText(253),
  displayName: optionalText(200),
  environmentId: nullableUuid,
  locationId: nullableUuid,
  assetCode: optionalText(100),
};

export const kubernetesClusterCreateSchema = z.object({
  ...assetFields,
  name: name(200),
  endpoint: z.url("Enter a valid Kubernetes API endpoint, e.g. https://api.cluster.example.com:6443").max(500),
  version: optionalText(100),
  integrationId: nullableUuid,
  connectionStatus: z.enum(CONNECTION_STATES).default("unknown"),
});

export const kubernetesClusterUpdateSchema = kubernetesClusterCreateSchema.partial().extend({
  name: name(200).optional(),
  endpoint: z.url("Enter a valid Kubernetes API endpoint").max(500).optional(),
  // `.partial()` keeps `.default()` values, so override this to avoid resetting.
  connectionStatus: z.enum(CONNECTION_STATES).optional(),
});

export const kubernetesNodeCreateSchema = z.object({
  ...assetFields,
  clusterId: z.string().uuid("Select a cluster"),
  name: name(),
  status: z.string().trim().max(50).optional().default("Unknown"),
  roles: z.array(z.string().trim().max(100)).max(20).optional().default([]),
  version: optionalText(100),
  osImage: optionalText(200),
  containerRuntime: optionalText(150),
  internalIp: optionalIp,
  externalIp: optionalIp,
  cpuCapacityCores: optionalInt(0, 1_000_000),
  memoryCapacityMb: optionalInt(0, 100_000_000),
  podCapacity: optionalInt(0, 1_000_000),
  podCount: optionalInt(0, 1_000_000),
});

export const kubernetesNodeUpdateSchema = kubernetesNodeCreateSchema.partial().extend({
  name: name().optional(),
});

export const kubernetesWorkloadCreateSchema = z.object({
  ...assetFields,
  clusterId: z.string().uuid("Select a cluster"),
  kind: z.enum(KUBERNETES_WORKLOAD_KINDS),
  namespace: name(),
  name: name(),
  status: z.string().trim().max(50).optional().default("unknown"),
  replicasDesired: optionalInt(0, 1_000_000),
  replicasReady: optionalInt(0, 1_000_000),
  replicasAvailable: optionalInt(0, 1_000_000),
  images: z.array(z.string().trim().max(500)).max(50).optional().default([]),
});

export const kubernetesWorkloadUpdateSchema = kubernetesWorkloadCreateSchema.partial().extend({
  kind: z.enum(KUBERNETES_WORKLOAD_KINDS).optional(),
  namespace: name().optional(),
  name: name().optional(),
});

export const kubernetesQueryFilters = ["clusterId", "namespace", "status", "kind", "phase"] as const;
