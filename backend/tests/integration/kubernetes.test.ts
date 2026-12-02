import { afterAll, describe, expect, it } from "vitest";
import supertest from "supertest";
import { app, adminUser, prisma, viewerUser } from "../helpers";

const createdAssetIds: string[] = [];
const createdClusterIds: string[] = [];

afterAll(async () => {
  await prisma.kubernetesCluster.deleteMany({ where: { id: { in: createdClusterIds } } });
  await prisma.asset.deleteMany({ where: { id: { in: createdAssetIds } } });
  await prisma.$disconnect();
});

describe("Kubernetes inventory", () => {
  it("requires the kubernetes permissions", async () => {
    const viewer = await viewerUser();
    const response = await supertest(app)
      .get("/api/v1/kubernetes/clusters")
      .set("authorization", `Bearer ${viewer.token}`);
    expect(response.status).toBe(200);
    expect(Array.isArray(response.body.data)).toBe(true);
  });

  it("creates a cluster, node and workload with linked assets", async () => {
    const admin = await adminUser();
    const suffix = Date.now();
    const clusterResponse = await supertest(app)
      .post("/api/v1/kubernetes/clusters")
      .set("authorization", `Bearer ${admin.token}`)
      .send({
        name: `integration-cluster-${suffix}`,
        endpoint: `https://integration-${suffix}.example.test:6443`,
        version: "v1.31.2",
      });

    expect(clusterResponse.status).toBe(201);
    const cluster = clusterResponse.body.data;
    createdClusterIds.push(cluster.id);
    createdAssetIds.push(cluster.assetId);
    expect(cluster.assetId).toBeTruthy();

    const nodeResponse = await supertest(app)
      .post("/api/v1/kubernetes/nodes")
      .set("authorization", `Bearer ${admin.token}`)
      .send({
        clusterId: cluster.id,
        name: `worker-${suffix}`,
        status: "Ready",
        internalIp: "10.0.0.20",
        cpuCapacityCores: 8,
        memoryCapacityMb: 16384,
      });

    expect(nodeResponse.status).toBe(201);
    createdAssetIds.push(nodeResponse.body.data.assetId);

    const workloadResponse = await supertest(app)
      .post("/api/v1/kubernetes/workloads")
      .set("authorization", `Bearer ${admin.token}`)
      .send({
        clusterId: cluster.id,
        kind: "Deployment",
        namespace: "default",
        name: `api-${suffix}`,
        replicasDesired: 2,
        replicasReady: 2,
      });

    expect(workloadResponse.status).toBe(201);
    createdAssetIds.push(workloadResponse.body.data.assetId);

    const list = await supertest(app)
      .get("/api/v1/kubernetes/nodes")
      .query({ clusterId: cluster.id })
      .set("authorization", `Bearer ${admin.token}`);
    expect(list.status).toBe(200);
    expect(list.body.data).toHaveLength(1);
    expect(list.body.data[0].name).toBe(`worker-${suffix}`);

    const workloads = await supertest(app)
      .get("/api/v1/kubernetes/workloads")
      .query({ clusterId: cluster.id, kind: "Deployment" })
      .set("authorization", `Bearer ${admin.token}`);
    expect(workloads.status).toBe(200);
    expect(workloads.body.data[0].replicasReady).toBe(2);
  });

  it("soft-deletes the cluster and optionally its asset", async () => {
    const admin = await adminUser();
    const suffix = Date.now();
    const createResponse = await supertest(app)
      .post("/api/v1/kubernetes/clusters")
      .set("authorization", `Bearer ${admin.token}`)
      .send({
        name: `delete-cluster-${suffix}`,
        endpoint: `https://delete-${suffix}.example.test:6443`,
      });
    expect(createResponse.status).toBe(201);
    const cluster = createResponse.body.data;

    const response = await supertest(app)
      .delete(`/api/v1/kubernetes/clusters/${cluster.id}`)
      .query({ deleteAsset: "true" })
      .set("authorization", `Bearer ${admin.token}`);
    expect(response.status).toBe(204);

    const stored = await prisma.kubernetesCluster.findUniqueOrThrow({ where: { id: cluster.id } });
    expect(stored.deletedAt).not.toBeNull();
    const asset = await prisma.asset.findUniqueOrThrow({ where: { id: cluster.assetId } });
    expect(asset.deletedAt).not.toBeNull();
    createdAssetIds.push(cluster.assetId);
  });
});
