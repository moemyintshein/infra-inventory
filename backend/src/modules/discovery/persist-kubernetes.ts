import { Prisma, type Integration } from "@prisma/client";
import type { Tx } from "../../lib/prisma";
import type { DiscoveredKubernetes } from "./types";

function bigint(value: number | null | undefined): bigint {
  return BigInt(Math.max(0, Math.round(value ?? 0)));
}

function json(value: unknown): Prisma.InputJsonValue {
  return (value ?? {}) as Prisma.InputJsonValue;
}

/**
 * Upserts Kubernetes cluster/node/workload records. When the cluster record is
 * processed, its snapshot also writes namespaces, pods, services, ingresses and
 * persistent storage in the same transaction.
 */
export async function applyKubernetes(
  tx: Tx,
  integration: Integration,
  discovered: DiscoveredKubernetes,
  assetId: string | null,
): Promise<void> {
  const now = new Date();
  const clusterData = discovered.cluster;

  const existingCluster =
    (await tx.kubernetesCluster.findFirst({ where: { integrationId: integration.id } })) ??
    (await tx.kubernetesCluster.findFirst({ where: { endpoint: clusterData.endpoint, deletedAt: null } })) ??
    (await tx.kubernetesCluster.findFirst({ where: { name: clusterData.name, deletedAt: null } }));
  if (existingCluster?.integrationId && existingCluster.integrationId !== integration.id) {
    throw new Error(
      `Kubernetes cluster "${clusterData.name}" is already linked to another integration. Detach it before running discovery.`,
    );
  }

  const clusterValues = {
    name: clusterData.name,
    endpoint: clusterData.endpoint,
    version: clusterData.version ?? null,
    connectionStatus: "connected" as const,
    integrationId: integration.id,
    lastSyncAt: now,
    lastTestedAt: now,
    deletedAt: null,
    ...(discovered.entity === "cluster" && assetId ? { assetId } : {}),
  };

  const cluster = existingCluster
    ? await tx.kubernetesCluster.update({ where: { id: existingCluster.id }, data: clusterValues })
    : await tx.kubernetesCluster.create({
        data: {
          ...clusterValues,
          assetId: discovered.entity === "cluster" ? assetId : null,
        },
      });

  if (discovered.entity === "node" && discovered.node) {
    const node = discovered.node;
    const values = {
      clusterId: cluster.id,
      name: node.name,
      status: node.status ?? "Unknown",
      roles: json(node.roles ?? []),
      version: node.version ?? null,
      osImage: node.osImage ?? null,
      containerRuntime: node.containerRuntime ?? null,
      internalIp: node.internalIp ?? null,
      externalIp: node.externalIp ?? null,
      cpuCapacityCores: node.cpuCapacityCores ?? null,
      memoryCapacityMb: node.memoryCapacityMb ?? null,
      podCapacity: node.podCapacity ?? null,
      ...(node.podCount !== undefined && node.podCount !== null ? { podCount: node.podCount } : {}),
      lastSyncAt: now,
      ...(assetId ? { assetId } : {}),
    };
    await tx.kubernetesNode.upsert({
      where: { clusterId_name: { clusterId: cluster.id, name: node.name } },
      create: { ...values, podCount: node.podCount ?? 0 },
      update: values,
    });
    return;
  }

  if (discovered.entity === "workload" && discovered.workload) {
    const workload = discovered.workload;
    const values = {
      clusterId: cluster.id,
      kind: workload.kind,
      namespace: workload.namespace,
      name: workload.name,
      status: workload.status ?? "unknown",
      replicasDesired: workload.replicasDesired ?? null,
      replicasReady: workload.replicasReady ?? null,
      replicasAvailable: workload.replicasAvailable ?? null,
      images: json(workload.images ?? []),
      lastSyncAt: now,
      ...(assetId ? { assetId } : {}),
    };
    await tx.kubernetesWorkload.upsert({
      where: {
        clusterId_kind_namespace_name: {
          clusterId: cluster.id,
          kind: workload.kind,
          namespace: workload.namespace,
          name: workload.name,
        },
      },
      create: values,
      update: values,
    });
    return;
  }

  if (discovered.entity !== "cluster") return;

  // -------------------------------------------------------------------------
  // Cluster snapshot: high-churn module records.
  // -------------------------------------------------------------------------

  const namespaces = discovered.namespaces ?? [];
  const pods = discovered.pods ?? [];
  const services = discovered.services ?? [];
  const ingresses = discovered.ingresses ?? [];
  const persistentVolumes = discovered.persistentVolumes ?? [];
  const persistentVolumeClaims = discovered.persistentVolumeClaims ?? [];
  for (const namespace of namespaces) {
    const values = {
      clusterId: cluster.id,
      name: namespace.name,
      status: namespace.status ?? "Active",
      labels: json(namespace.labels ?? {}),
      workloadCount: namespace.workloadCount ?? 0,
      podCount: namespace.podCount ?? 0,
    };
    await tx.kubernetesNamespace.upsert({
      where: { clusterId_name: { clusterId: cluster.id, name: namespace.name } },
      create: values,
      update: values,
    });
  }

  const nodeRows = await tx.kubernetesNode.findMany({
    where: { clusterId: cluster.id },
    select: { id: true, name: true },
  });
  const nodeByName = new Map(nodeRows.map((node) => [node.name, node.id]));

  const workloadRows = await tx.kubernetesWorkload.findMany({
    where: { clusterId: cluster.id },
    select: { id: true, kind: true, namespace: true, name: true },
  });
  const workloadByKey = new Map(
    workloadRows.map((workload) => [`${workload.kind}/${workload.namespace}/${workload.name}`, workload.id]),
  );

  const podCountByNode = new Map<string, number>();
  for (const pod of pods) {
    if (!pod.nodeName) continue;
    podCountByNode.set(pod.nodeName, (podCountByNode.get(pod.nodeName) ?? 0) + 1);
    const values = {
      clusterId: cluster.id,
      namespace: pod.namespace,
      name: pod.name,
      nodeId: pod.nodeName ? (nodeByName.get(pod.nodeName) ?? null) : null,
      workloadId: pod.workloadExternalId ? (workloadByKey.get(pod.workloadExternalId) ?? null) : null,
      phase: pod.phase ?? "Unknown",
      qosClass: pod.qosClass ?? null,
      podIp: pod.podIp ?? null,
      hostIp: pod.hostIp ?? null,
      restartCount: pod.restartCount ?? 0,
      containerCount: pod.containerCount ?? 0,
      images: json(pod.images ?? []),
      cpuRequestMillicores: pod.cpuRequestMillicores ?? null,
      memoryRequestMb: pod.memoryRequestMb ?? null,
      cpuLimitMillicores: pod.cpuLimitMillicores ?? null,
      memoryLimitMb: pod.memoryLimitMb ?? null,
      startedAt: pod.startedAt ?? null,
      lastSyncAt: now,
    };
    await tx.kubernetesPod.upsert({
      where: {
        clusterId_namespace_name: { clusterId: cluster.id, namespace: pod.namespace, name: pod.name },
      },
      create: values,
      update: values,
    });
  }

  for (const [nodeName, count] of podCountByNode) {
    const nodeId = nodeByName.get(nodeName);
    if (nodeId) await tx.kubernetesNode.update({ where: { id: nodeId }, data: { podCount: count } });
  }

  for (const service of services) {
    const values = {
      clusterId: cluster.id,
      namespace: service.namespace,
      name: service.name,
      type: service.type ?? "ClusterIP",
      clusterIp: service.clusterIp ?? null,
      externalIps: json(service.externalIps ?? []),
      selector: json(service.selector ?? {}),
      ports: json(service.ports ?? []),
      lastSyncAt: now,
    };
    await tx.kubernetesService.upsert({
      where: {
        clusterId_namespace_name: { clusterId: cluster.id, namespace: service.namespace, name: service.name },
      },
      create: values,
      update: values,
    });
  }

  for (const ingress of ingresses) {
    const values = {
      clusterId: cluster.id,
      namespace: ingress.namespace,
      name: ingress.name,
      className: ingress.className ?? null,
      hosts: json(ingress.hosts ?? []),
      tls: json(ingress.tls ?? []),
      lastSyncAt: now,
    };
    await tx.kubernetesIngress.upsert({
      where: {
        clusterId_namespace_name: { clusterId: cluster.id, namespace: ingress.namespace, name: ingress.name },
      },
      create: values,
      update: values,
    });
  }

  for (const volume of persistentVolumes) {
    const values = {
      clusterId: cluster.id,
      name: volume.name,
      capacityBytes: bigint(volume.capacityBytes),
      accessModes: json(volume.accessModes ?? []),
      reclaimPolicy: volume.reclaimPolicy ?? null,
      status: volume.status ?? "Unknown",
      storageClass: volume.storageClass ?? null,
      claimNamespace: volume.claimNamespace ?? null,
      claimName: volume.claimName ?? null,
      lastSyncAt: now,
    };
    await tx.kubernetesPersistentVolume.upsert({
      where: { clusterId_name: { clusterId: cluster.id, name: volume.name } },
      create: values,
      update: values,
    });
  }

  for (const claim of persistentVolumeClaims) {
    const values = {
      clusterId: cluster.id,
      namespace: claim.namespace,
      name: claim.name,
      status: claim.status ?? "Unknown",
      volumeName: claim.volumeName ?? null,
      capacityBytes: bigint(claim.capacityBytes),
      accessModes: json(claim.accessModes ?? []),
      storageClass: claim.storageClass ?? null,
      lastSyncAt: now,
    };
    await tx.kubernetesPersistentVolumeClaim.upsert({
      where: {
        clusterId_namespace_name: { clusterId: cluster.id, namespace: claim.namespace, name: claim.name },
      },
      create: values,
      update: values,
    });
  }

  // Remove records the cluster no longer reports. The provider throws if any
  // list call fails, so a successful snapshot is complete for the configured
  // namespace scope.
  if (discovered.pods !== undefined) {
    if (pods.length > 0) {
      await tx.kubernetesPod.deleteMany({
        where: { clusterId: cluster.id, NOT: { OR: pods.map((pod) => ({ namespace: pod.namespace, name: pod.name })) } },
      });
    } else {
      await tx.kubernetesPod.deleteMany({ where: { clusterId: cluster.id } });
    }
  }

  if (discovered.services !== undefined) {
    if (services.length > 0) {
      await tx.kubernetesService.deleteMany({
        where: {
          clusterId: cluster.id,
          NOT: { OR: services.map((service) => ({ namespace: service.namespace, name: service.name })) },
        },
      });
    } else {
      await tx.kubernetesService.deleteMany({ where: { clusterId: cluster.id } });
    }
  }

  if (discovered.ingresses !== undefined) {
    if (ingresses.length > 0) {
      await tx.kubernetesIngress.deleteMany({
        where: {
          clusterId: cluster.id,
          NOT: { OR: ingresses.map((ingress) => ({ namespace: ingress.namespace, name: ingress.name })) },
        },
      });
    } else {
      await tx.kubernetesIngress.deleteMany({ where: { clusterId: cluster.id } });
    }
  }

  if (discovered.persistentVolumes !== undefined) {
    if (persistentVolumes.length > 0) {
      await tx.kubernetesPersistentVolume.deleteMany({
        where: { clusterId: cluster.id, NOT: { name: { in: persistentVolumes.map((volume) => volume.name) } } },
      });
    } else {
      await tx.kubernetesPersistentVolume.deleteMany({ where: { clusterId: cluster.id } });
    }
  }

  if (discovered.persistentVolumeClaims !== undefined) {
    if (persistentVolumeClaims.length > 0) {
      await tx.kubernetesPersistentVolumeClaim.deleteMany({
        where: {
          clusterId: cluster.id,
          NOT: { OR: persistentVolumeClaims.map((claim) => ({ namespace: claim.namespace, name: claim.name })) },
        },
      });
    } else {
      await tx.kubernetesPersistentVolumeClaim.deleteMany({ where: { clusterId: cluster.id } });
    }
  }

  if (discovered.nodes !== undefined) {
    const nodes = discovered.nodes;
    if (nodes.length > 0) {
      await tx.kubernetesNode.deleteMany({
        where: { clusterId: cluster.id, NOT: { name: { in: nodes.map((node) => node.name) } } },
      });
    } else {
      await tx.kubernetesNode.deleteMany({ where: { clusterId: cluster.id } });
    }
  }

  if (discovered.workloads !== undefined) {
    const workloads = discovered.workloads;
    if (workloads.length > 0) {
      await tx.kubernetesWorkload.deleteMany({
        where: {
          clusterId: cluster.id,
          NOT: {
            OR: workloads.map((workload) => ({
              kind: workload.kind,
              namespace: workload.namespace,
              name: workload.name,
            })),
          },
        },
      });
    } else {
      await tx.kubernetesWorkload.deleteMany({ where: { clusterId: cluster.id } });
    }
  }

  if (discovered.namespaces !== undefined) {
    if (namespaces.length > 0) {
      await tx.kubernetesNamespace.deleteMany({
        where: { clusterId: cluster.id, NOT: { name: { in: namespaces.map((namespace) => namespace.name) } } },
      });
    } else {
      await tx.kubernetesNamespace.deleteMany({ where: { clusterId: cluster.id } });
    }
  }

  const [nodeCount, workloadCount] = await Promise.all([
    tx.kubernetesNode.count({ where: { clusterId: cluster.id } }),
    tx.kubernetesWorkload.count({ where: { clusterId: cluster.id } }),
  ]);

  await tx.kubernetesCluster.update({
    where: { id: cluster.id },
    data: {
      nodeCount,
      namespaceCount: namespaces.length,
      workloadCount,
      podCount: pods.length,
      serviceCount: services.length,
      ingressCount: ingresses.length,
      pvCount: persistentVolumes.length,
    },
  });
}
