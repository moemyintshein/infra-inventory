import { prisma } from "../../lib/prisma";
import { contains } from "../../lib/query";

export interface SearchHit {
  id: string;
  title: string;
  subtitle: string;
  href: string;
  badge?: string;
}

export interface SearchGroup {
  key: string;
  label: string;
  total: number;
  items: SearchHit[];
}

/**
 * Global search across inventory modules. Uses indexed `ILIKE` queries backed
 * by trigram GIN indexes; each group is capped so the endpoint stays fast.
 */
export async function globalSearch(query: string, perGroup = 5): Promise<{ groups: SearchGroup[]; tookMs: number }> {
  const started = Date.now();
  const q = query.trim();
  if (q.length < 2) return { groups: [], tookMs: 0 };

  const numeric = Number(q);
  const isPort = Number.isInteger(numeric) && numeric > 0 && numeric <= 65535;

  const [
    assets,
    assetTotal,
    applications,
    applicationTotal,
    storageSystems,
    storageTotal,
    networkDevices,
    networkTotal,
    services,
    serviceTotal,
    ports,
    portTotal,
    ipAddresses,
    ipTotal,
    kubernetesClusters,
    kubernetesClusterTotal,
    kubernetesWorkloads,
    kubernetesWorkloadTotal,
    documents,
    documentTotal,
  ] = await Promise.all([
    prisma.asset.findMany({
      where: {
        deletedAt: null,
        OR: [
          { hostname: contains(q) },
          { displayName: contains(q) },
          { assetTag: contains(q) },
          { serialNumber: contains(q) },
          { primaryIp: contains(q) },
          { managementIp: contains(q) },
          { ownerName: contains(q) },
          { assetCode: contains(q) },
          { assetCategory: contains(q) },
        ],
      },
      select: {
        id: true,
        hostname: true,
        displayName: true,
        primaryIp: true,
        status: true,
        assetType: { select: { name: true, category: true } },
      },
      orderBy: { hostname: "asc" },
      take: perGroup,
    }),
    prisma.asset.count({
      where: {
        deletedAt: null,
        OR: [
          { hostname: contains(q) },
          { displayName: contains(q) },
          { assetTag: contains(q) },
          { serialNumber: contains(q) },
          { primaryIp: contains(q) },
          { managementIp: contains(q) },
          { ownerName: contains(q) },
          { assetCode: contains(q) },
          { assetCategory: contains(q) },
        ],
      },
    }),
    prisma.application.findMany({
      where: {
        deletedAt: null,
        OR: [{ name: contains(q) }, { code: contains(q) }, { businessOwner: contains(q) }, { technicalOwner: contains(q) }, { ownerEmail: contains(q) }],
      },
      select: { id: true, name: true, code: true, criticality: true, status: true },
      orderBy: { name: "asc" },
      take: perGroup,
    }),
    prisma.application.count({
      where: {
        deletedAt: null,
        OR: [{ name: contains(q) }, { code: contains(q) }, { businessOwner: contains(q) }, { technicalOwner: contains(q) }],
      },
    }),
    prisma.storageSystem.findMany({
      where: {
        deletedAt: null,
        AND: [{ OR: [{ assetId: null }, { asset: { deletedAt: null } }] }],
        OR: [{ name: contains(q) }, { vendor: contains(q) }, { serialNumber: contains(q) }, { managementIp: contains(q) }],
      },
      select: { id: true, name: true, vendor: true, model: true, usagePercent: true },
      orderBy: { name: "asc" },
      take: perGroup,
    }),
    prisma.storageSystem.count({
      where: {
        deletedAt: null,
        AND: [{ OR: [{ assetId: null }, { asset: { deletedAt: null } }] }],
        OR: [{ name: contains(q) }, { vendor: contains(q) }, { serialNumber: contains(q) }, { managementIp: contains(q) }],
      },
    }),
    prisma.networkDevice.findMany({
      where: {
        deletedAt: null,
        OR: [{ hostname: contains(q) }, { managementIp: contains(q) }, { serialNumber: contains(q) }, { vendor: contains(q) }, { model: contains(q) }],
      },
      select: { id: true, hostname: true, managementIp: true, vendor: true, model: true, deviceRole: true },
      orderBy: { hostname: "asc" },
      take: perGroup,
    }),
    prisma.networkDevice.count({
      where: {
        deletedAt: null,
        OR: [{ hostname: contains(q) }, { managementIp: contains(q) }, { serialNumber: contains(q) }, { vendor: contains(q) }, { model: contains(q) }],
      },
    }),
    prisma.service.findMany({
      where: { OR: [{ name: contains(q) }, { displayName: contains(q) }, { vendor: contains(q) }] },
      select: { id: true, name: true, displayName: true, version: true },
      orderBy: { name: "asc" },
      take: perGroup,
    }),
    prisma.service.count({ where: { OR: [{ name: contains(q) }, { displayName: contains(q) }, { vendor: contains(q) }] } }),
    prisma.port.findMany({
      where: {
        OR: [
          { serviceName: contains(q) },
          { processName: contains(q) },
          ...(isPort ? [{ portNumber: numeric }] : []),
          { asset: { hostname: contains(q), deletedAt: null } },
        ],
      },
      select: {
        id: true,
        portNumber: true,
        protocol: true,
        serviceName: true,
        listeningStatus: true,
        asset: { select: { id: true, hostname: true } },
      },
      orderBy: [{ portNumber: "asc" }],
      take: perGroup,
    }),
    prisma.port.count({
      where: {
        OR: [
          { serviceName: contains(q) },
          { processName: contains(q) },
          ...(isPort ? [{ portNumber: numeric }] : []),
          { asset: { hostname: contains(q), deletedAt: null } },
        ],
      },
    }),
    prisma.iPAddress.findMany({
      where: { OR: [{ address: contains(q) }, { hostname: contains(q) }, { dnsName: contains(q) }] },
      select: {
        id: true,
        address: true,
        assignmentStatus: true,
        hostname: true,
        asset: { select: { id: true, hostname: true } },
        subnet: { select: { cidr: true } },
      },
      orderBy: { address: "asc" },
      take: perGroup,
    }),
    prisma.iPAddress.count({ where: { OR: [{ address: contains(q) }, { hostname: contains(q) }, { dnsName: contains(q) }] } }),
    prisma.kubernetesCluster.findMany({
      where: {
        deletedAt: null,
        OR: [{ name: contains(q) }, { endpoint: contains(q) }, { version: contains(q) }],
      },
      select: { id: true, name: true, endpoint: true, version: true, nodeCount: true, podCount: true },
      orderBy: { name: "asc" },
      take: perGroup,
    }),
    prisma.kubernetesCluster.count({
      where: { deletedAt: null, OR: [{ name: contains(q) }, { endpoint: contains(q) }, { version: contains(q) }] },
    }),
    prisma.kubernetesWorkload.findMany({
      where: { cluster: { deletedAt: null }, OR: [{ name: contains(q) }, { namespace: contains(q) }, { kind: contains(q) }] },
      select: {
        id: true,
        kind: true,
        namespace: true,
        name: true,
        status: true,
        cluster: { select: { id: true, name: true } },
      },
      orderBy: [{ namespace: "asc" }, { name: "asc" }],
      take: perGroup,
    }),
    prisma.kubernetesWorkload.count({
      where: { cluster: { deletedAt: null }, OR: [{ name: contains(q) }, { namespace: contains(q) }, { kind: contains(q) }] },
    }),
    prisma.document.findMany({
      where: {
        deletedAt: null,
        OR: [{ title: contains(q) }, { content: contains(q) }, { tags: { has: q } }],
      },
      select: { id: true, title: true, category: true },
      orderBy: { updatedAt: "desc" },
      take: perGroup,
    }),
    prisma.document.count({
      where: { deletedAt: null, OR: [{ title: contains(q) }, { content: contains(q) }, { tags: { has: q } }] },
    }),
  ]);

  const groups: SearchGroup[] = [
    {
      key: "assets",
      label: "Assets",
      total: assetTotal,
      items: assets.map((asset) => ({
        id: asset.id,
        title: asset.displayName ?? asset.hostname,
        subtitle: [asset.hostname, asset.primaryIp, asset.assetType.name].filter(Boolean).join(" · "),
        href: `/assets/${asset.id}`,
        badge: asset.assetType.category,
      })),
    },
    {
      key: "applications",
      label: "Applications",
      total: applicationTotal,
      items: applications.map((app) => ({
        id: app.id,
        title: app.name,
        subtitle: `${app.code} · ${app.criticality} criticality`,
        href: `/applications/${app.id}`,
        badge: "application",
      })),
    },
    {
      key: "storage",
      label: "Storage",
      total: storageTotal,
      items: storageSystems.map((system) => ({
        id: system.id,
        title: system.name,
        subtitle: [system.vendor, system.model, `${system.usagePercent.toFixed(1)}% used`].filter(Boolean).join(" · "),
        href: `/storage/${system.id}`,
        badge: "storage",
      })),
    },
    {
      key: "network",
      label: "Network",
      total: networkTotal,
      items: networkDevices.map((device) => ({
        id: device.id,
        title: device.hostname ?? device.managementIp ?? "Network device",
        subtitle: [device.vendor, device.model, device.managementIp].filter(Boolean).join(" · "),
        href: `/network/${device.id}`,
        badge: device.deviceRole,
      })),
    },
    {
      key: "services",
      label: "Services",
      total: serviceTotal,
      items: services.map((service) => ({
        id: service.id,
        title: service.displayName ?? service.name,
        subtitle: [service.name, service.version].filter(Boolean).join(" · "),
        href: `/services?serviceId=${service.id}`,
        badge: "service",
      })),
    },
    {
      key: "ports",
      label: "Ports",
      total: portTotal,
      items: ports.map((port) => ({
        id: port.id,
        title: `${port.portNumber}/${port.protocol}`,
        subtitle: [port.serviceName, port.asset.hostname].filter(Boolean).join(" · "),
        href: `/assets/${port.asset.id}?tab=ports`,
        badge: port.listeningStatus,
      })),
    },
    {
      key: "ip-addresses",
      label: "IP Addresses",
      total: ipTotal,
      items: ipAddresses.map((ip) => ({
        id: ip.id,
        title: ip.address,
        subtitle: [ip.hostname, ip.subnet?.cidr, ip.assignmentStatus].filter(Boolean).join(" · "),
        href: ip.asset ? `/assets/${ip.asset.id}?tab=network` : `/network/ip-addresses?q=${encodeURIComponent(ip.address)}`,
        badge: ip.assignmentStatus,
      })),
    },
    {
      key: "kubernetes-clusters",
      label: "Kubernetes Clusters",
      total: kubernetesClusterTotal,
      items: kubernetesClusters.map((cluster) => ({
        id: cluster.id,
        title: cluster.name,
        subtitle: [cluster.endpoint, cluster.version, `${cluster.nodeCount} node(s)`, `${cluster.podCount} pod(s)`].filter(Boolean).join(" · "),
        href: `/kubernetes?tab=clusters&q=${encodeURIComponent(cluster.name)}`,
        badge: "kubernetes",
      })),
    },
    {
      key: "kubernetes-workloads",
      label: "Kubernetes Workloads",
      total: kubernetesWorkloadTotal,
      items: kubernetesWorkloads.map((workload) => ({
        id: workload.id,
        title: `${workload.kind} ${workload.name}`,
        subtitle: [workload.namespace, workload.cluster.name, workload.status].filter(Boolean).join(" · "),
        href: `/kubernetes?tab=workloads&q=${encodeURIComponent(workload.name)}`,
        badge: workload.kind.toLowerCase(),
      })),
    },
    {
      key: "documents",
      label: "Documentation",
      total: documentTotal,
      items: documents.map((doc) => ({
        id: doc.id,
        title: doc.title,
        subtitle: doc.category.replace(/_/g, " "),
        href: `/documentation/${doc.id}`,
        badge: "document",
      })),
    },
  ].filter((group) => group.total > 0);

  return { groups, tookMs: Date.now() - started };
}
