import type { Request } from "express";
import { prisma } from "../../lib/prisma";
import { BadRequestError, ConflictError, NotFoundError } from "../../lib/errors";
import { recordAudit, type AuditActor } from "../../lib/audit";
import { decryptSecret, encryptSecret } from "../../lib/crypto";
import { fetchWithRedirects, fetchWithTlsOptions, fetchWithTlsPolicy, shouldSkipTlsVerify } from "../../lib/tls-fetch";
import { apiBaseUrl } from "../../lib/url";

const integrationInclude = {
  credential: { select: { id: true, name: true, username: true, secretType: true, rotatedAt: true } },
  createdBy: { select: { id: true, email: true } },
  _count: { select: { jobs: true } },
};

function publicIntegration<T extends { credential?: { id: string; name: string; username: string | null; secretType: string; rotatedAt: Date | null } | null }>(
  integration: T,
) {
  return {
    ...integration,
    credential: integration.credential
      ? { ...integration.credential, secretConfigured: true }
      : null,
  };
}

export async function listIntegrations() {
  const integrations = await prisma.integration.findMany({
    where: { deletedAt: null },
    include: integrationInclude,
    orderBy: { name: "asc" },
  });
  return integrations.map(publicIntegration);
}

export async function getIntegration(id: string) {
  const integration = await prisma.integration.findFirst({ where: { id, deletedAt: null }, include: integrationInclude });
  if (!integration) throw new NotFoundError("Integration");
  return publicIntegration(integration);
}

export async function getInventorySummary(id: string) {
  const integration = await prisma.integration.findFirst({
    where: { id, deletedAt: null },
    select: {
      id: true,
      name: true,
      type: true,
      vendor: true,
      endpoint: true,
      isEnabled: true,
      connectionStatus: true,
      lastTestedAt: true,
      lastSyncAt: true,
    },
  });
  if (!integration) throw new NotFoundError("Integration");

  const [assets, jobCount, lastJob, manager, storageSystems, networkDeviceCount, networkInterfaceCount, kubernetesCluster] = await Promise.all([
    prisma.asset.findMany({
      where: { discoveryIntegrationId: id, deletedAt: null },
      select: { assetType: { select: { slug: true, name: true, category: true } } },
    }),
    prisma.discoveryJob.count({ where: { integrationId: id } }),
    prisma.discoveryJob.findFirst({
      where: { integrationId: id },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        status: true,
        mode: true,
        createdAt: true,
        startedAt: true,
        finishedAt: true,
        discoveredCount: true,
        createdCount: true,
        updatedCount: true,
        skippedCount: true,
        errorCount: true,
      },
    }),
    prisma.virtualizationManager.findFirst({
      where: { integrationId: id, deletedAt: null },
      include: {
        _count: { select: { datacenters: true, hypervisors: true, virtualMachines: true, datastores: true } },
        datacenters: { select: { _count: { select: { clusters: true } } } },
      },
    }),
    prisma.storageSystem.findMany({
      where: { integrationId: id, deletedAt: null },
      select: {
        healthStatus: true,
        totalBytes: true,
        usedBytes: true,
        _count: { select: { pools: true, volumes: true } },
      },
    }),
    prisma.networkDevice.count({ where: { deletedAt: null, asset: { discoveryIntegrationId: id } } }),
    prisma.networkInterface.count({ where: { asset: { discoveryIntegrationId: id } } }),
    prisma.kubernetesCluster.findFirst({
      where: { integrationId: id, deletedAt: null },
      select: {
        id: true,
        name: true,
        endpoint: true,
        version: true,
        connectionStatus: true,
        nodeCount: true,
        namespaceCount: true,
        workloadCount: true,
        podCount: true,
        serviceCount: true,
        ingressCount: true,
        pvCount: true,
        lastSyncAt: true,
      },
    }),
  ]);

  const byType = new Map<string, { slug: string; name: string; count: number }>();
  for (const asset of assets) {
    const existing = byType.get(asset.assetType.slug);
    if (existing) existing.count += 1;
    else byType.set(asset.assetType.slug, { slug: asset.assetType.slug, name: asset.assetType.name, count: 1 });
  }

  const vmware = manager
    ? {
        manager: {
          id: manager.id,
          name: manager.name,
          endpoint: manager.endpoint,
          version: manager.version,
          connectionStatus: manager.connectionStatus,
          lastSyncAt: manager.lastSyncAt,
        },
        datacenters: manager._count.datacenters,
        clusters: manager.datacenters.reduce((total, datacenter) => total + datacenter._count.clusters, 0),
        hypervisors: manager._count.hypervisors,
        virtualMachines: manager._count.virtualMachines,
        datastores: manager._count.datastores,
      }
    : integration.type === "vmware"
      ? { manager: null, datacenters: 0, clusters: 0, hypervisors: 0, virtualMachines: 0, datastores: 0 }
      : null;

  const storage =
    storageSystems.length > 0 ||
    integration.type === "storage_powerstore" ||
    integration.type === "storage_unity" ||
    integration.type === "storage_powerprotect"
      ? {
          systems: storageSystems.length,
          pools: storageSystems.reduce((total, system) => total + system._count.pools, 0),
          volumes: storageSystems.reduce((total, system) => total + system._count.volumes, 0),
          totalBytes: storageSystems.reduce((total, system) => total + system.totalBytes, 0n).toString(),
          usedBytes: storageSystems.reduce((total, system) => total + system.usedBytes, 0n).toString(),
          unhealthy: storageSystems.filter((system) => ["warning", "critical"].includes(system.healthStatus)).length,
        }
      : null;

  return {
    integration,
    assets: {
      total: assets.length,
      byType: [...byType.values()].sort((a, b) => b.count - a.count),
    },
    vmware,
    kubernetes:
      kubernetesCluster || integration.type === "kubernetes"
        ? {
            cluster: kubernetesCluster,
            nodes: kubernetesCluster?.nodeCount ?? 0,
            namespaces: kubernetesCluster?.namespaceCount ?? 0,
            workloads: kubernetesCluster?.workloadCount ?? 0,
            pods: kubernetesCluster?.podCount ?? 0,
            services: kubernetesCluster?.serviceCount ?? 0,
            ingresses: kubernetesCluster?.ingressCount ?? 0,
            persistentVolumes: kubernetesCluster?.pvCount ?? 0,
          }
        : null,
    storage,
    network:
      networkDeviceCount > 0 || integration.type === "network"
        ? { devices: networkDeviceCount, interfaces: networkInterfaceCount }
        : null,
    discovery: {
      jobs: jobCount,
      lastJob,
    },
  };
}

export async function createIntegration(input: Record<string, unknown>, actor: AuditActor, req: Request) {
  const duplicate = await prisma.integration.findFirst({
    where: { name: input.name as string, deletedAt: null },
  });
  if (duplicate) throw new ConflictError("An integration with this name already exists");

  if (input.credentialId) {
    const credential = await prisma.credentialReference.findUnique({ where: { id: input.credentialId as string } });
    if (!credential) throw new BadRequestError("The selected credential does not exist");
  }

  const integration = await prisma.integration.create({
    data: {
      name: input.name as string,
      type: input.type as never,
      vendor: (input.vendor as string) ?? null,
      endpoint: (input.endpoint as string) ?? null,
      config: (input.config as never) ?? {},
      credentialId: (input.credentialId as string | undefined) ?? null,
      isEnabled: (input.isEnabled as boolean) ?? true,
      schedule: (input.schedule as string) ?? null,
      createdById: actor.id,
    },
    include: integrationInclude,
  });

  await recordAudit({
    action: "integration.created",
    entityType: "integration",
    entityId: integration.id,
    changes: { name: integration.name, type: integration.type, endpoint: integration.endpoint },
    actor,
    req,
  });
  return publicIntegration(integration);
}

export async function updateIntegration(id: string, input: Record<string, unknown>, actor: AuditActor, req: Request) {
  const existing = await prisma.integration.findFirst({ where: { id, deletedAt: null } });
  if (!existing) throw new NotFoundError("Integration");

  if (input.type !== undefined && input.type !== existing.type) {
    throw new BadRequestError("The integration type cannot be changed after creation");
  }

  if (input.name !== undefined && input.name !== existing.name) {
    const duplicate = await prisma.integration.findFirst({
      where: { name: input.name as string, deletedAt: null, NOT: { id } },
    });
    if (duplicate) throw new ConflictError("An integration with this name already exists");
  }

  if (input.credentialId) {
    const credential = await prisma.credentialReference.findUnique({ where: { id: input.credentialId as string } });
    if (!credential) throw new BadRequestError("The selected credential does not exist");
  }

  const integration = await prisma.integration.update({
    where: { id },
    data: {
      ...(input.name !== undefined ? { name: input.name as string } : {}),
      ...(input.vendor !== undefined ? { vendor: (input.vendor as string) ?? null } : {}),
      ...(input.endpoint !== undefined ? { endpoint: (input.endpoint as string) ?? null } : {}),
      ...(input.config !== undefined ? { config: input.config as never } : {}),
      ...(input.credentialId !== undefined ? { credentialId: input.credentialId as string | null } : {}),
      ...(input.isEnabled !== undefined ? { isEnabled: input.isEnabled as boolean } : {}),
      ...(input.schedule !== undefined ? { schedule: (input.schedule as string) ?? null } : {}),
    },
    include: integrationInclude,
  });
  await recordAudit({ action: "integration.updated", entityType: "integration", entityId: id, changes: input, actor, req });
  return publicIntegration(integration);
}

export async function deleteIntegration(id: string, actor: AuditActor, req: Request) {
  const existing = await prisma.integration.findFirst({ where: { id, deletedAt: null } });
  if (!existing) throw new NotFoundError("Integration");
  await prisma.integration.update({ where: { id }, data: { deletedAt: new Date(), isEnabled: false, credentialId: null } });
  await recordAudit({ action: "integration.deleted", entityType: "integration", entityId: id, changes: { name: existing.name }, actor, req });
}

// ---------------------------------------------------------------------------
// Credentials — secrets are encrypted at rest and never returned by the API.
// ---------------------------------------------------------------------------

export async function listCredentials() {
  const credentials = await prisma.credentialReference.findMany({
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      username: true,
      secretType: true,
      keyVersion: true,
      rotatedAt: true,
      lastUsedAt: true,
      createdAt: true,
      _count: { select: { integrations: true } },
    },
  });
  return credentials.map((credential) => ({ ...credential, secretConfigured: true }));
}

export async function createCredential(input: Record<string, unknown>, actor: AuditActor, req: Request) {
  const duplicate = await prisma.credentialReference.findUnique({ where: { name: input.name as string } });
  if (duplicate) throw new ConflictError("A credential with this name already exists");

  const credential = await prisma.credentialReference.create({
    data: {
      name: input.name as string,
      username: (input.username as string) ?? null,
      encryptedSecret: encryptSecret(input.secret as string),
      secretType: (input.secretType as string) ?? "password",
      createdById: actor.id,
    },
    select: { id: true, name: true, username: true, secretType: true, createdAt: true },
  });
  await recordAudit({ action: "credential.created", entityType: "credential", entityId: credential.id, changes: { name: credential.name }, actor, req });
  return { ...credential, secretConfigured: true };
}

export async function updateCredential(id: string, input: Record<string, unknown>, actor: AuditActor, req: Request) {
  const existing = await prisma.credentialReference.findUnique({ where: { id } });
  if (!existing) throw new NotFoundError("Credential");

  const credential = await prisma.credentialReference.update({
    where: { id },
    data: {
      ...(input.name !== undefined ? { name: input.name as string } : {}),
      ...(input.username !== undefined ? { username: (input.username as string) ?? null } : {}),
      ...(input.secretType !== undefined ? { secretType: input.secretType as string } : {}),
      ...(input.secret !== undefined
        ? { encryptedSecret: encryptSecret(input.secret as string), rotatedAt: new Date(), keyVersion: { increment: 1 } }
        : {}),
    },
    select: { id: true, name: true, username: true, secretType: true, rotatedAt: true },
  });
  await recordAudit({
    action: "credential.updated",
    entityType: "credential",
    entityId: id,
    changes: { name: credential.name, secretRotated: input.secret !== undefined },
    actor,
    req,
  });
  return { ...credential, secretConfigured: true };
}

export async function deleteCredential(id: string, actor: AuditActor, req: Request) {
  const existing = await prisma.credentialReference.findUnique({ where: { id }, include: { _count: { select: { integrations: true } } } });
  if (!existing) throw new NotFoundError("Credential");
  if (existing._count.integrations > 0) {
    throw new ConflictError("This credential is used by an integration. Detach it first.");
  }
  await prisma.credentialReference.delete({ where: { id } });
  await recordAudit({ action: "credential.deleted", entityType: "credential", entityId: id, changes: { name: existing.name }, actor, req });
}

// ---------------------------------------------------------------------------
// Connection test
// ---------------------------------------------------------------------------

export interface ConnectionTestResult {
  status: "connected" | "failed";
  message: string;
  details?: Record<string, unknown>;
  latencyMs: number;
}

function effectiveCredential(credential: { username: string | null; encryptedSecret: string; secretType: string } | null) {
  if (!credential) return null;
  return {
    username: credential.username,
    secret: decryptSecret(credential.encryptedSecret),
    type: credential.secretType,
  };
}

type EffectiveCredential = ReturnType<typeof effectiveCredential>;

interface ProbeOutcome {
  status: ConnectionTestResult["status"];
  message: string;
  details?: Record<string, unknown>;
}

function basicAuthorization(username: string, secret: string): string {
  return `Basic ${Buffer.from(`${username}:${secret}`).toString("base64")}`;
}

function genericHeaders(credential: EffectiveCredential): Record<string, string> {
  const headers: Record<string, string> = { accept: "application/json, text/plain, */*" };
  if (!credential) return headers;
  if (credential.type === "token") headers.authorization = `Bearer ${credential.secret}`;
  else if (credential.username) headers.authorization = basicAuthorization(credential.username, credential.secret);
  return headers;
}

async function probeGeneric(
  base: string,
  type: string,
  credential: EffectiveCredential,
  signal: AbortSignal,
  skipTlsVerify = false,
): Promise<ProbeOutcome> {
  const probePath =
    type === "ansible"
      ? "/api/v2/ping/"
      : type === "storage_powerstore"
        ? "/api/rest/appliance?select=*"
        : type === "storage_unity"
          ? "/api/types/pool/instances?fields=id,name,sizeTotal,sizeUsed,sizeFree"
          : type === "storage_powerprotect"
            ? "/api/v1/dd-systems"
            : "";
  const url = probePath ? `${apiBaseUrl(base)}${probePath}` : base;
  const headers = genericHeaders(credential);
  if (type === "storage_unity") headers["X-EMC-REST-CLIENT"] = "true";
  const response = await fetchWithRedirects(url, { method: "GET", headers, signal }, { skipTlsVerify });

  const redirected = response.status >= 300 && response.status < 400;
  const reachable = response.status < 500 && !redirected;
  const authenticationRejected = response.status === 401 || response.status === 403;
  const status = reachable && !authenticationRejected ? "connected" : "failed";
  const location = response.headers.get("location");
  const message = redirected
    ? type === "storage_unity"
      ? `Unity redirected the REST API request to its CAS/Unisphere login (HTTP ${response.status})${location ? ` at ${location}` : ""}. Verify the credential and that REST API basic authentication is enabled.`
      : `Endpoint redirected the request (HTTP ${response.status})${location ? ` to ${location}` : ""}. Check the endpoint URL and authentication settings.`
    : authenticationRejected
      ? `Endpoint reachable but authentication was rejected (HTTP ${response.status})`
      : reachable
        ? `Endpoint responded with HTTP ${response.status}`
        : `Endpoint returned HTTP ${response.status}`;

  return { status, message, details: { httpStatus: response.status } };
}

/**
 * vCenter's /sdk WSDL is served without authentication, so probing it cannot
 * prove that the credential is valid. Opening a REST session does: a 2xx means
 * the account authenticated, while 401/403 means the credential was rejected.
 */
async function probeVmware(
  base: string,
  credential: EffectiveCredential,
  signal: AbortSignal,
  skipTlsVerify = false,
): Promise<ProbeOutcome> {
  if (!credential) {
    return {
      status: "failed",
      message: "A username and password credential is required for vCenter",
      details: { credential: false },
    };
  }

  const headers: Record<string, string> = { accept: "application/json" };
  let method: "GET" | "POST" = "POST";

  if (credential.type === "token") {
    headers["vmware-api-session-id"] = credential.secret;
    method = "GET";
  } else if (credential.username) {
    headers.authorization = basicAuthorization(credential.username, credential.secret);
  } else {
    return { status: "failed", message: "The vCenter credential has no username", details: { credential: false } };
  }

  const response = await fetchWithTlsPolicy(`${base}/api/session`, { method, headers, signal, redirect: "manual" }, skipTlsVerify);
  const sessionId = response.headers.get("vmware-api-session-id");

  // Close the session created by this probe; a cleanup failure must not mask the result.
  if (method === "POST" && sessionId) {
    await fetchWithTlsPolicy(`${base}/api/session`, {
      method: "DELETE",
      headers: { "vmware-api-session-id": sessionId },
      signal,
      redirect: "manual",
    }, skipTlsVerify).catch(() => undefined);
  }

  if (response.status === 401 || response.status === 403) {
    return {
      status: "failed",
      message:
        "vCenter rejected the credential (HTTP 401/403). Check the username format (for example user@vsphere.local) and that the account is not locked.",
      details: { httpStatus: response.status, authenticated: false },
    };
  }

  if (!response.ok) {
    return {
      status: "failed",
      message: `vCenter returned HTTP ${response.status} from /api/session`,
      details: { httpStatus: response.status },
    };
  }

  return {
    status: "connected",
    message: "vCenter accepted the credential and opened a session",
    details: { httpStatus: response.status, authenticated: true },
  };
}

async function probeKubernetes(
  base: string,
  credential: EffectiveCredential,
  signal: AbortSignal,
  config: unknown,
): Promise<ProbeOutcome> {
  if (!credential || credential.type !== "token") {
    return {
      status: "failed",
      message: "Kubernetes discovery requires a service-account token credential",
      details: { credential: false },
    };
  }

  const options = config && typeof config === "object" ? (config as { skipTlsVerify?: boolean; caPem?: string }) : {};
  const response = await fetchWithTlsOptions(
    `${base.replace(/\/+$/, "")}/version`,
    {
      method: "GET",
      headers: { accept: "application/json", authorization: `Bearer ${credential.secret}` },
      signal,
      redirect: "manual",
    },
    { skipTlsVerify: options.skipTlsVerify === true, caPem: options.caPem ?? null },
  );

  if (response.status === 401 || response.status === 403) {
    return {
      status: "failed",
      message: "The Kubernetes API rejected the service-account token (HTTP 401/403). Check the token and read-only RBAC bindings.",
      details: { httpStatus: response.status, authenticated: false },
    };
  }
  if (!response.ok) {
    return {
      status: "failed",
      message: `Kubernetes API returned HTTP ${response.status} from /version`,
      details: { httpStatus: response.status },
    };
  }
  return {
    status: "connected",
    message: "Kubernetes API accepted the service-account token",
    details: { httpStatus: response.status, authenticated: true },
  };
}

function describeFetchFailure(error: unknown, integrationType?: string): { message: string; code?: string } {
  if (error instanceof Error && error.name === "AbortError") {
    return { message: "Connection timed out after 8 seconds" };
  }

  const cause = error instanceof Error ? (error as Error & { cause?: unknown }).cause : undefined;
  const code =
    typeof (cause as { code?: unknown } | undefined)?.code === "string"
      ? (cause as { code: string }).code
      : undefined;

  switch (code) {
    case "ENOTFOUND":
    case "EAI_AGAIN":
      return {
        code,
        message:
          "Connection failed: the endpoint hostname could not be resolved from the container. Add DNS or an extra_hosts entry.",
      };
    case "UNABLE_TO_VERIFY_LEAF_SIGNATURE":
    case "SELF_SIGNED_CERT_IN_CHAIN":
    case "DEPTH_ZERO_SELF_SIGNED_CERT":
      return {
        code,
        message:
          integrationType === "vmware"
            ? "Connection failed: the TLS certificate is not trusted. Install the VMware VMCA root, or enable Skip TLS certificate verification for this integration."
            : "Connection failed: the TLS certificate is not trusted. Install the endpoint CA, or enable Skip TLS certificate verification for this integration.",
      };
    case "ERR_TLS_CERT_ALTNAME_INVALID":
      return {
        code,
        message:
          integrationType === "vmware"
            ? "Connection failed: the endpoint does not match the certificate. Use the vCenter DNS name instead of its IP address."
            : "Connection failed: the endpoint does not match the certificate. Use the hostname covered by the certificate instead of its IP address.",
      };
    case "ECONNREFUSED":
      return { code, message: "Connection failed: the endpoint refused the connection." };
    default:
      return { code, message: code ? `Connection failed (${code})` : "Connection failed" };
  }
}

/**
 * Performs a lightweight, bounded connectivity check against the configured
 * endpoint. It never returns or logs the credential material.
 */
export async function testIntegration(id: string): Promise<ConnectionTestResult> {
  const integration = await prisma.integration.findFirst({
    where: { id, deletedAt: null },
    include: { credential: true },
  });
  if (!integration) throw new NotFoundError("Integration");
  if (!integration.endpoint) throw new BadRequestError("This integration has no endpoint configured");

  const started = Date.now();
  const credential = effectiveCredential(integration.credential);
  const base = integration.endpoint.replace(/\/+$/, "");

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8_000);
    let probe: ProbeOutcome;
    const skipTlsVerify = shouldSkipTlsVerify(integration.config);
    try {
      probe =
        integration.type === "vmware"
          ? await probeVmware(base, credential, controller.signal, skipTlsVerify)
          : integration.type === "kubernetes"
            ? await probeKubernetes(base, credential, controller.signal, integration.config)
            : await probeGeneric(base, integration.type, credential, controller.signal, skipTlsVerify);
    } finally {
      clearTimeout(timeout);
    }

    await prisma.integration.update({
      where: { id },
      data: { connectionStatus: probe.status, lastTestedAt: new Date() },
    });
    if (integration.credentialId) {
      await prisma.credentialReference.update({ where: { id: integration.credentialId }, data: { lastUsedAt: new Date() } });
    }

    return { ...probe, latencyMs: Date.now() - started };
  } catch (error) {
    const latencyMs = Date.now() - started;
    const failure = describeFetchFailure(error, integration.type);
    await prisma.integration.update({
      where: { id },
      data: { connectionStatus: "failed", lastTestedAt: new Date() },
    });
    return { status: "failed", message: failure.message, latencyMs, details: { error: failure.code ?? "unknown" } };
  }
}

// ---------------------------------------------------------------------------
// Discovery history (execution arrives in Phase 3)
// ---------------------------------------------------------------------------

export async function listDiscoveryJobs(filters: {
  page: number;
  pageSize: number;
  status?: string;
  source?: string;
  integrationId?: string;
}) {
  const where = {
    ...(filters.status ? { status: filters.status as never } : {}),
    ...(filters.source ? { source: filters.source as never } : {}),
    ...(filters.integrationId ? { integrationId: filters.integrationId } : {}),
  };
  const [total, items] = await prisma.$transaction([
    prisma.discoveryJob.count({ where }),
    prisma.discoveryJob.findMany({
      where,
      include: { integration: { select: { id: true, name: true, type: true } }, triggeredBy: { select: { id: true, email: true } } },
      orderBy: { createdAt: "desc" },
      skip: (filters.page - 1) * filters.pageSize,
      take: filters.pageSize,
    }),
  ]);
  return { items, total };
}

export async function getDiscoveryJob(id: string) {
  const job = await prisma.discoveryJob.findUnique({
    where: { id },
    include: {
      integration: { select: { id: true, name: true, type: true } },
      triggeredBy: { select: { id: true, email: true } },
      results: {
        orderBy: { createdAt: "asc" },
        take: 500,
        include: { asset: { select: { id: true, hostname: true } } },
      },
    },
  });
  if (!job) throw new NotFoundError("Discovery job");
  return job;
}
