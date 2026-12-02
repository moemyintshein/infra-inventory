import { afterEach, describe, expect, it, vi } from "vitest";
import type { Integration } from "@prisma/client";
import { kubernetes as kubernetesProvider } from "../../src/modules/discovery/providers/kubernetes";
import type { DiscoveryContext } from "../../src/modules/discovery/types";

const integration = {
  id: "00000000-0000-7000-8000-000000000030",
  name: "prod-cluster",
  type: "kubernetes",
  endpoint: "https://k8s.example.com:6443",
  config: {},
  isEnabled: true,
  deletedAt: null,
} as unknown as Integration;

function context(overrides: Partial<DiscoveryContext> = {}, config: Record<string, unknown> = {}): DiscoveryContext {
  return {
    job: { id: "00000000-0000-7000-8000-000000000031", mode: "full" },
    integration: { ...integration, config } as Integration,
    credential: { username: null, secret: "service-account-token", type: "token" },
    signal: new AbortController().signal,
    logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } as never,
    isCancelled: async () => false,
    ...overrides,
  };
}

function json(body: unknown): Response {
  return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
}

function kubernetesFetch(): ReturnType<typeof vi.fn> {
  return vi.fn(async (input: string | URL | Request) => {
    const url = new URL(String(input));
    switch (url.pathname) {
      case "/version":
        return json({ gitVersion: "v1.31.2" });
      case "/api/v1/nodes":
        return json({
          items: [
            {
              metadata: { name: "worker-01", labels: { "node-role.kubernetes.io/worker": "" } },
              status: {
                conditions: [{ type: "Ready", status: "True" }],
                nodeInfo: { kubeletVersion: "v1.31.2", osImage: "Ubuntu 24.04", containerRuntimeVersion: "containerd://2.0.0" },
                addresses: [{ type: "InternalIP", address: "10.0.0.11" }],
                capacity: { cpu: "8", memory: "16Gi", pods: "110" },
              },
            },
          ],
        });
      case "/api/v1/namespaces":
        return json({ items: [{ metadata: { name: "default" }, status: { phase: "Active" } }] });
      case "/apis/apps/v1/deployments":
        return json({
          items: [
            {
              metadata: { name: "api", namespace: "default" },
              spec: { replicas: 2, template: { spec: { containers: [{ image: "example/api:1.2.3" }] } } },
              status: { readyReplicas: 2, availableReplicas: 2 },
            },
          ],
        });
      case "/apis/apps/v1/statefulsets":
      case "/apis/apps/v1/daemonsets":
      case "/apis/networking.k8s.io/v1/ingresses":
        return json({ items: [] });
      case "/api/v1/pods":
        return json({
          items: [
            {
              metadata: {
                name: "api-7c9f8d6b5-abcde",
                namespace: "default",
                ownerReferences: [{ kind: "ReplicaSet", name: "api-7c9f8d6b5" }],
              },
              spec: {
                nodeName: "worker-01",
                containers: [
                  { image: "example/api:1.2.3", resources: { requests: { cpu: "250m", memory: "256Mi" }, limits: { memory: "512Mi" } } },
                ],
              },
              status: { phase: "Running", qosClass: "Burstable", podIP: "10.244.0.5", hostIP: "10.0.0.11", containerStatuses: [{ restartCount: 1 }] },
            },
          ],
        });
      case "/api/v1/services":
        return json({
          items: [
            {
              metadata: { name: "api", namespace: "default" },
              spec: { type: "ClusterIP", clusterIP: "10.96.0.10", ports: [{ port: 80, targetPort: 8080, protocol: "TCP" }] },
            },
          ],
        });
      case "/api/v1/persistentvolumes":
        return json({
          items: [
            {
              metadata: { name: "pv-data" },
              spec: { capacity: { storage: "10Gi" }, accessModes: ["ReadWriteOnce"], storageClassName: "fast", claimRef: { namespace: "default", name: "data" } },
              status: { phase: "Bound" },
            },
          ],
        });
      case "/api/v1/persistentvolumeclaims":
        return json({
          items: [
            {
              metadata: { name: "data", namespace: "default" },
              spec: { volumeName: "pv-data", storageClassName: "fast", accessModes: ["ReadWriteOnce"], resources: { requests: { storage: "10Gi" } } },
              status: { phase: "Bound", capacity: { storage: "10Gi" } },
            },
          ],
        });
      default:
        return new Response(null, { status: 404 });
    }
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Kubernetes provider", () => {
  it("discovers nodes, workloads and the cluster snapshot", async () => {
    vi.stubGlobal("fetch", kubernetesFetch());

    const records = await kubernetesProvider.discover(context());
    const node = records.find((record) => record.assetTypeSlug === "kubernetes_node");
    const workload = records.find((record) => record.assetTypeSlug === "kubernetes_workload");
    const cluster = records.find((record) => record.assetTypeSlug === "kubernetes_cluster");

    expect(records).toHaveLength(3);
    expect(node?.kubernetes?.node?.status).toBe("Ready");
    expect(node?.kubernetes?.node?.internalIp).toBe("10.0.0.11");
    expect(workload?.kubernetes?.workload?.kind).toBe("Deployment");
    expect(workload?.kubernetes?.workload?.replicasReady).toBe(2);
    expect(cluster?.kubernetes?.entity).toBe("cluster");
    expect(cluster?.kubernetes?.cluster.version).toBe("v1.31.2");
    expect(cluster?.kubernetes?.pods?.[0]?.workloadExternalId).toBe("Deployment/default/api");
    expect(cluster?.kubernetes?.pods?.[0]?.memoryRequestMb).toBe(256);
    expect(cluster?.kubernetes?.namespaces?.[0]?.podCount).toBe(1);
    expect(cluster?.kubernetes?.persistentVolumes?.[0]?.capacityBytes).toBe(10 * 1024 ** 3);
    expect(cluster?.kubernetes?.persistentVolumeClaims?.[0]?.capacityBytes).toBe(10 * 1024 ** 3);
  });

  it("filters excluded namespaces", async () => {
    vi.stubGlobal("fetch", kubernetesFetch());

    const records = await kubernetesProvider.discover(context({}, { namespaceExclude: ["default"] }));
    const cluster = records.find((record) => record.assetTypeSlug === "kubernetes_cluster");

    expect(cluster?.kubernetes?.namespaces).toEqual([]);
    expect(cluster?.kubernetes?.pods).toEqual([]);
    expect(records.some((record) => record.assetTypeSlug === "kubernetes_workload")).toBe(false);
  });

  it("requires a token credential and a valid endpoint", async () => {
    await expect(
      kubernetesProvider.discover(context({ credential: null })),
    ).rejects.toThrow("service-account token");

    const invalid = { ...integration, endpoint: "not-a-url", config: { caPem: "not a certificate" } } as unknown as Integration;
    expect(() => kubernetesProvider.validate(invalid)).toThrow("valid Kubernetes API endpoint");
  });
});
