import type { Asset, AssetSource, Integration, IntegrationType, JobMode, Prisma } from "@prisma/client";
import { prisma, type Tx } from "../../lib/prisma";
import { diffFields } from "../../lib/audit";
import { logger } from "../../lib/logger";
import { decryptSecret } from "../../lib/crypto";
import { getSettings } from "../../lib/settings";
import { getProvider } from "./registry";
import { getProvenance, protectedFields } from "./provenance";
import { applyVmware } from "./persist-vmware";
import { applyStorage } from "./persist-storage";
import { applyNetwork } from "./persist-network";
import { applyKubernetes } from "./persist-kubernetes";
import type { DiscoveredHost, DiscoveredOperatingSystem, DiscoveredServerDetail } from "./types";

const DIRECT_ASSET_FIELDS = [
  "assetTag",
  "displayName",
  "manufacturer",
  "model",
  "serialNumber",
  "managementIp",
  "primaryIp",
  "osVersion",
  "cpuModel",
  "cpuCores",
  "memoryMb",
  "diskBytes",
  "datacenter",
  "rackUnit",
  "ownerName",
  "ownerEmail",
  "ownerPhone",
  "businessApplication",
  "description",
  "status",
] as const;

interface HostOutcome {
  assetId: string | null;
  action: "created" | "updated" | "skipped" | "unchanged" | "stale" | "error";
  message: string | null;
  diff: Record<string, { from: unknown; to: unknown }> | null;
}

export function sourceForIntegration(type: IntegrationType): AssetSource {
  switch (type) {
    case "vmware":
      return "vmware";
    case "ansible":
      return "ansible";
    case "storage_powerstore":
    case "storage_unity":
    case "storage_powerprotect":
      return "storage_api";
    case "network":
      return "network_api";
    case "kubernetes":
      return "kubernetes";
    case "device_import":
      return "import";
  }
}

async function resolveEnvironmentId(name: string | null | undefined, db: Tx | typeof prisma): Promise<string | null> {
  if (!name) return null;
  const environment = await db.environment.findFirst({
    where: { OR: [{ name }, { slug: name }] },
    select: { id: true },
  });
  return environment?.id ?? null;
}

async function resolveLocationId(code: string | null | undefined, db: Tx | typeof prisma): Promise<string | null> {
  if (!code) return null;
  const location = await db.location.findFirst({
    where: { OR: [{ code }, { name: code }] },
    select: { id: true },
  });
  return location?.id ?? null;
}

async function resolveOperatingSystemId(
  os: DiscoveredOperatingSystem | undefined,
  db: Tx | typeof prisma,
  create: boolean,
): Promise<string | null> {
  if (!os) return null;
  const existing = await db.operatingSystem.findFirst({
    where: { name: os.name, version: os.version },
    select: { id: true },
  });
  if (existing) return existing.id;
  if (!create) return null;
  const created = await db.operatingSystem.create({
    data: {
      name: os.name,
      version: os.version,
      family: os.family ?? "linux",
      vendor: os.vendor ?? null,
    },
    select: { id: true },
  });
  return created.id;
}

async function buildDesiredFields(
  host: DiscoveredHost,
  db: Tx | typeof prisma,
  createReferenceData: boolean,
): Promise<{ desired: Record<string, unknown>; fieldNames: string[] }> {
  const desired: Record<string, unknown> = {};

  for (const field of DIRECT_ASSET_FIELDS) {
    const value = host.fields[field];
    if (value === undefined) continue;
    desired[field] = field === "diskBytes" && value !== null ? BigInt(value) : value;
  }

  const environmentId = await resolveEnvironmentId(host.fields.environmentName, db);
  if (host.fields.environmentName !== undefined) desired.environmentId = environmentId;

  const locationId = await resolveLocationId(host.fields.locationCode, db);
  if (host.fields.locationCode !== undefined) desired.locationId = locationId;

  const operatingSystemId = await resolveOperatingSystemId(host.operatingSystem, db, createReferenceData);
  if (operatingSystemId) desired.operatingSystemId = operatingSystemId;

  return { desired, fieldNames: Object.keys(desired) };
}

function pickFields(source: Record<string, unknown>, keep: Set<string>): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(source)) {
    if (keep.has(key)) result[key] = value;
  }
  return result;
}

async function findExistingAsset(host: DiscoveredHost, integration: Integration): Promise<Asset | null> {
  const byExternalId = await prisma.asset.findFirst({
    where: { discoveryIntegrationId: integration.id, sourceRef: host.externalId, deletedAt: null },
  });
  if (byExternalId) return byExternalId;

  // Fallbacks are for manual/imported assets that existed before discovery.
  // They must not match another discovered record: VMware guests may share a
  // hostname (clones), and two integrations may legitimately contain the same
  // hostname. sourceRef is the stable identity once a provider owns a record.
  const manualOrLegacy = {
    deletedAt: null,
    OR: [
      { discoveryIntegrationId: null },
      { discoveryIntegrationId: integration.id, sourceRef: null },
    ],
  };

  if (host.fields.assetTag) {
    const byTag = await prisma.asset.findFirst({
      where: { ...manualOrLegacy, assetTag: host.fields.assetTag },
    });
    if (byTag) return byTag;
  }

  if (host.fields.serialNumber) {
    const bySerial = await prisma.asset.findFirst({
      where: { ...manualOrLegacy, serialNumber: host.fields.serialNumber },
    });
    if (bySerial) return bySerial;
  }

  return prisma.asset.findFirst({
    where: {
      ...manualOrLegacy,
      hostname: { equals: host.hostname, mode: "insensitive" },
    },
  });
}

async function applyServerDetail(
  tx: Tx,
  assetId: string,
  detail: DiscoveredServerDetail | undefined,
  asset: Asset,
): Promise<void> {
  if (!detail) return;
  const existing = await tx.serverDetail.findUnique({ where: { assetId } });
  const data = {
    formFactor: detail.formFactor ?? null,
    cpuSockets: detail.cpuSockets ?? null,
    cpuThreads: detail.cpuThreads ?? null,
    raidController: detail.raidController ?? null,
    biosVersion: detail.biosVersion ?? null,
    iloType: detail.iloType ?? null,
    iloIp: detail.iloIp ?? null,
    powerState: detail.powerState ?? null,
    cpuCores: asset.cpuCores,
    memoryMb: asset.memoryMb,
    diskBytes: asset.diskBytes,
  };
  if (existing) {
    await tx.serverDetail.update({ where: { assetId }, data });
  } else {
    await tx.serverDetail.create({ data: { assetId, ...data } });
  }
}

async function applyInterfaces(tx: Tx, assetId: string, host: DiscoveredHost): Promise<void> {
  for (const iface of host.interfaces ?? []) {
    if (!iface.name?.trim()) continue;
    const data = {
      type: iface.type ?? "ethernet",
      macAddress: iface.macAddress ?? null,
      ipAddress: iface.ipAddress ?? null,
      speedMbps: iface.speedMbps ?? null,
      status: iface.status ?? "unknown",
      isPhysical: iface.isPhysical ?? true,
      description: iface.description ?? null,
      discoveredAt: new Date(),
    };
    await tx.networkInterface.upsert({
      where: { assetId_name: { assetId, name: iface.name.trim() } },
      create: { assetId, name: iface.name.trim(), ...data },
      update: data,
    });
  }
}

async function applyIpAddresses(tx: Tx, assetId: string, host: DiscoveredHost): Promise<void> {
  for (const ip of host.ipAddresses ?? []) {
    if (!ip.address?.trim()) continue;
    const subnet = ip.subnetCidr
      ? await tx.subnet.findUnique({ where: { cidr: ip.subnetCidr }, select: { id: true, vlanId: true } })
      : null;
    const iface = ip.interfaceName
      ? await tx.networkInterface.findUnique({
          where: { assetId_name: { assetId, name: ip.interfaceName } },
          select: { id: true, vlanId: true },
        })
      : null;
    const existing = await tx.iPAddress.findFirst({
      where: { assetId, address: ip.address },
      select: { id: true },
    });
    const data = {
      subnetId: subnet?.id ?? null,
      gateway: ip.gateway ?? null,
      vlanId: subnet?.vlanId ?? iface?.vlanId ?? null,
      assetId,
      interfaceId: iface?.id ?? null,
      assignmentStatus: "assigned" as const,
      hostname: ip.hostname ?? host.hostname,
      dnsName: ip.dnsName ?? null,
      notes: ip.notes ?? null,
    };
    if (existing) {
      await tx.iPAddress.update({ where: { id: existing.id }, data });
    } else {
      await tx.iPAddress.create({ data: { address: ip.address.trim(), ...data } });
    }
  }
}

async function applyServicesAndPorts(tx: Tx, assetId: string, host: DiscoveredHost, source: AssetSource): Promise<void> {
  for (const service of host.services ?? []) {
    if (!service.name?.trim()) continue;
    const name = service.name.trim();
    const version = service.version ?? "";
    let definition = await tx.service.findFirst({ where: { name, version }, select: { id: true } });
    if (!definition) {
      definition = await tx.service.create({
        data: {
          name,
          version,
          displayName: service.displayName ?? null,
          serviceType: service.serviceType ?? null,
          vendor: service.vendor ?? null,
          description: service.description ?? null,
        },
        select: { id: true },
      });
    }
    await tx.assetService.upsert({
      where: { assetId_serviceId: { assetId, serviceId: definition.id } },
      create: {
        assetId,
        serviceId: definition.id,
        startupType: service.startupType ?? "unknown",
        runningStatus: service.runningStatus ?? "unknown",
        processName: service.processName ?? null,
        version: service.version ?? null,
        source,
        lastDiscoveredAt: new Date(),
      },
      update: {
        startupType: service.startupType ?? "unknown",
        runningStatus: service.runningStatus ?? "unknown",
        processName: service.processName ?? null,
        version: service.version ?? null,
        source,
        lastDiscoveredAt: new Date(),
      },
    });
  }

  for (const port of host.ports ?? []) {
    if (!Number.isInteger(port.portNumber) || port.portNumber < 1 || port.portNumber > 65535) continue;
    const protocol = port.protocol ?? "tcp";
    const bindAddress = port.bindAddress ?? "0.0.0.0";
    await tx.port.upsert({
      where: {
        assetId_portNumber_protocol_bindAddress: {
          assetId,
          portNumber: port.portNumber,
          protocol,
          bindAddress,
        },
      },
      create: {
        assetId,
        portNumber: port.portNumber,
        protocol,
        bindAddress,
        listeningStatus: port.listeningStatus ?? "unknown",
        processName: port.processName ?? null,
        serviceName: port.serviceName ?? null,
        description: port.description ?? null,
        source,
        isFirewallRule: false,
        lastDiscoveredAt: new Date(),
      },
      update: {
        listeningStatus: port.listeningStatus ?? "unknown",
        processName: port.processName ?? null,
        serviceName: port.serviceName ?? null,
        description: port.description ?? null,
        source,
        lastDiscoveredAt: new Date(),
      },
    });
  }
}

async function writeResult(
  jobId: string,
  outcome: HostOutcome,
  entityType: string,
  externalId: string,
  tx?: Tx,
): Promise<void> {
  const db = tx ?? prisma;
  await db.discoveryResult.create({
    data: {
      jobId,
      entityType,
      externalId: externalId.slice(0, 255),
      action: outcome.action,
      assetId: outcome.assetId,
      message: outcome.message,
      diff: (outcome.diff ?? undefined) as Prisma.InputJsonValue | undefined,
    },
  });
}

async function applyHost(
  jobId: string,
  integration: Integration,
  host: DiscoveredHost,
  mode: JobMode,
  allowOverwriteManual: boolean,
): Promise<HostOutcome> {
  try {
    const datastoreOnly = !host.assetTypeSlug && Boolean(host.vmware?.datastore);
    if (!datastoreOnly && !host.assetTypeSlug) {
      return {
        assetId: null,
        action: "error",
        message: "A discovered record must define assetTypeSlug or a VMware datastore payload",
        diff: null,
      };
    }

    const assetType = host.assetTypeSlug
      ? await prisma.assetType.findUnique({ where: { slug: host.assetTypeSlug }, select: { id: true } })
      : null;
    if (host.assetTypeSlug && !assetType) {
      return {
        assetId: null,
        action: "error",
        message: `Asset type "${host.assetTypeSlug}" is not configured`,
        diff: null,
      };
    }

    const existing = datastoreOnly ? null : await findExistingAsset(host, integration);
    const { desired, fieldNames } = datastoreOnly
      ? { desired: {} as Record<string, unknown>, fieldNames: [] as string[] }
      : await buildDesiredFields(host, prisma, mode !== "dry_run");

    let writable = desired;
    let blocked: Record<string, unknown> = {};
    let protectedDetail = false;
    if (existing) {
      const provenance = await getProvenance("asset", existing.id);
      const provenanceFields = [...fieldNames, ...(host.serverDetail ? ["serverDetail"] : [])];
      const protectedSet = protectedFields({
        fields: provenanceFields,
        provenance,
        legacySource: existing.source,
        linkedToDiscovery: Boolean(existing.discoveryIntegrationId),
        allowOverwriteManual: allowOverwriteManual,
      });
      writable = pickFields(desired, new Set(fieldNames.filter((field) => !protectedSet.has(field))));
      blocked = pickFields(desired, protectedSet);
      protectedDetail = protectedSet.has("serverDetail") || protectedSet.has("operatingSystemId");
    }

    const source = host.source ?? sourceForIntegration(integration.type);
    const now = new Date();
    const diff = existing
      ? diffFields(existing as unknown as Record<string, unknown>, writable, Object.keys(writable))
      : null;

    if (mode === "dry_run") {
      // Show nested storage objects in the preview. The full run persists them
      // through applyStorage(), but the per-record result table otherwise only
      // shows the parent storage system.
      if (host.storage) {
        for (const pool of host.storage.pools ?? []) {
          await writeResult(
            jobId,
            {
              assetId: null,
              action: "updated",
              message: `Storage pool "${pool.name}" would be synchronised`,
              diff: {
                name: pool.name,
                totalBytes: pool.totalBytes ?? null,
                usedBytes: pool.usedBytes ?? null,
                freeBytes: pool.freeBytes ?? null,
                healthStatus: pool.healthStatus ?? "unknown",
              } as never,
            },
            "storage_pool",
            pool.externalId ?? pool.name,
          );
        }
        for (const volume of host.storage.volumes ?? []) {
          await writeResult(
            jobId,
            {
              assetId: null,
              action: "updated",
              message: `Storage volume "${volume.name}" would be synchronised`,
              diff: {
                name: volume.name,
                capacityBytes: volume.capacityBytes ?? null,
                usedBytes: volume.usedBytes ?? null,
                poolName: volume.poolName ?? null,
                lunId: volume.lunId ?? null,
              } as never,
            },
            "storage_volume",
            volume.externalId ?? volume.name,
          );
        }
      }

      if (datastoreOnly) {
        const outcome: HostOutcome = {
          assetId: null,
          action: "updated",
          message: "VMware datastore would be synchronised",
          diff: null,
        };
        await writeResult(jobId, outcome, "datastore", host.externalId);
        return outcome;
      }
      if (!existing) {
        await writeResult(
          jobId,
          { assetId: null, action: "created", message: "New asset would be created", diff: writable as never },
          "asset",
          host.externalId,
        );
        return { assetId: null, action: "created", message: "New asset would be created", diff: writable as never };
      }

      const changed = diff && Object.keys(diff).length > 0;
      const blockedCount = Object.keys(blocked).length + (protectedDetail ? 1 : 0);
      const message =
        blockedCount > 0
          ? `${blockedCount} manually maintained field(s) would be preserved`
          : changed
            ? "Existing asset would be updated"
            : "No changes detected";
      const outcome: HostOutcome = {
        assetId: existing.id,
        action: changed ? "updated" : blockedCount > 0 ? "skipped" : "unchanged",
        message,
        diff: diff ?? null,
      };
      await writeResult(jobId, outcome, "asset", host.externalId);
      return outcome;
    }

    const outcome = await prisma.$transaction(async (tx) => {
      if (datastoreOnly) {
        await applyVmware(tx, integration, host.vmware!, null);
        const result: HostOutcome = {
          assetId: null,
          action: "updated",
          message: "VMware datastore synchronised",
          diff: null,
        };
        await writeResult(jobId, result, "datastore", host.externalId, tx);
        return result;
      }

      const current = existing
        ? await tx.asset.update({
            where: { id: existing.id },
            data: {
              ...(writable as Prisma.AssetUncheckedUpdateInput),
              assetTypeId: assetType!.id,
              sourceRef: host.externalId,
              discoveryIntegrationId: integration.id,
              lastDiscoveredAt: now,
              staleAt: null,
              ...(existing.source !== "manual" ? { source } : {}),
            },
          })
        : await tx.asset.create({
            data: {
              ...(writable as Prisma.AssetUncheckedCreateInput),
              hostname: host.hostname,
              assetTypeId: assetType!.id,
              source,
              sourceRef: host.externalId,
              discoveryIntegrationId: integration.id,
              lastDiscoveredAt: now,
              status: (writable.status as Asset["status"]) ?? "active",
            },
          });

      if (host.serverDetail && !protectedDetail) {
        await applyServerDetail(tx, current.id, host.serverDetail, current);
      }
      if (host.vmware) {
        await applyVmware(tx, integration, host.vmware, current.id);
      }
      if (host.storage) {
        await applyStorage(tx, integration, host.storage, current.id);
      }
      if (host.network) {
        await applyNetwork(tx, integration, host.network, current.id);
      }
      if (host.kubernetes) {
        await applyKubernetes(tx, integration, host.kubernetes, current.id);
      }
      await applyInterfaces(tx, current.id, host);
      await applyIpAddresses(tx, current.id, host);
      await applyServicesAndPorts(tx, current.id, host, source);

      const writableNames = Object.keys(writable);
      if (writableNames.length > 0) {
        await Promise.all(
          writableNames.map((fieldName) =>
            tx.fieldProvenance.upsert({
              where: { entityType_entityId_fieldName: { entityType: "asset", entityId: current.id, fieldName } },
              create: { entityType: "asset", entityId: current.id, fieldName, source },
              update: { source },
            }),
          ),
        );
      }

      const blockedCount = Object.keys(blocked).length + (protectedDetail ? 1 : 0);
      const changed = diff ? Object.keys(diff).length > 0 : true;
      const action: HostOutcome["action"] = !existing ? "created" : changed ? "updated" : blockedCount > 0 ? "skipped" : "unchanged";
      const message =
        blockedCount > 0
          ? `${blockedCount} manually maintained field(s) preserved`
          : !existing
            ? "Asset discovered and created"
            : changed
              ? "Asset synchronised"
              : "No changes detected";

      const result: HostOutcome = { assetId: current.id, action, message, diff: diff ?? null };
      await writeResult(jobId, result, "asset", host.externalId, tx);
      return result;
    });

    return outcome;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Discovery failed for this record";
    logger.warn({ err: error, jobId, entity: host.externalId }, "Discovery record failed");
    await writeResult(jobId, { assetId: null, action: "error", message, diff: null }, "asset", host.externalId);
    return { assetId: null, action: "error", message, diff: null };
  }
}

async function markStale(
  jobId: string,
  integrationId: string,
  seen: Set<string>,
  dryRun: boolean,
): Promise<number> {
  const stale = await prisma.asset.findMany({
    where: {
      discoveryIntegrationId: integrationId,
      deletedAt: null,
      id: { notIn: [...seen] },
      staleAt: null,
    },
    select: { id: true, hostname: true, sourceRef: true },
  });

  for (const asset of stale) {
    await writeResult(
      jobId,
      {
        assetId: asset.id,
        action: "stale",
        message: dryRun ? "Asset would be flagged as stale" : "Asset was not returned by this discovery run",
        diff: null,
      },
      "asset",
      asset.sourceRef ?? asset.hostname,
    );
  }

  if (!dryRun && stale.length > 0) {
    await prisma.asset.updateMany({
      where: { id: { in: stale.map((asset) => asset.id) } },
      data: { staleAt: new Date() },
    });
  }

  return stale.length;
}

async function notify(
  type: "success" | "warning" | "error",
  title: string,
  message: string,
  link: string,
): Promise<void> {
  await prisma.notification
    .create({ data: { type: "discovery", level: type, title, message, link } })
    .catch((error) => logger.warn({ err: error }, "Failed to create discovery notification"));
}

export async function processDiscoveryJob(jobId: string): Promise<void> {
  const job = await prisma.discoveryJob.findUnique({
    where: { id: jobId },
    include: { integration: { include: { credential: true } } },
  });
  if (!job) {
    logger.warn({ jobId }, "Discovery job no longer exists");
    return;
  }
  if (job.status === "cancelled" || job.status === "completed" || job.status === "failed" || job.status === "partially_completed") {
    logger.debug({ jobId, status: job.status }, "Discovery job already finished");
    return;
  }
  if (!job.integration) {
    await prisma.discoveryJob.update({
      where: { id: jobId },
      data: {
        status: "failed",
        startedAt: job.startedAt ?? new Date(),
        finishedAt: new Date(),
        errorCount: { increment: 1 },
        errorDetails: { message: "The integration no longer exists" },
      },
    });
    return;
  }

  const integration = job.integration;
  const mode = job.mode;
  const dryRun = mode === "dry_run";
  const controller = new AbortController();

  await prisma.discoveryJob.update({
    where: { id: jobId },
    data: { status: "running", startedAt: job.startedAt ?? new Date() },
  });

  const isCancelled = async () => {
    const row = await prisma.discoveryJob.findUnique({ where: { id: jobId }, select: { cancelRequestedAt: true } });
    return Boolean(row?.cancelRequestedAt);
  };

  try {
    if (await isCancelled()) {
      controller.abort();
      await prisma.discoveryJob.update({
        where: { id: jobId },
        data: { status: "cancelled", finishedAt: new Date() },
      });
      return;
    }

    const provider = getProvider(integration.type);
    provider.validate(integration);

    const credential = integration.credential
      ? {
          username: integration.credential.username,
          secret: decryptSecret(integration.credential.encryptedSecret),
          type: integration.credential.secretType,
        }
      : null;

    const hosts = await provider.discover({
      job: { id: jobId, mode },
      integration,
      credential,
      signal: controller.signal,
      logger,
      isCancelled,
    });

    const settings = await getSettings();
    const seen = new Set<string>();
    const counters = { created: 0, updated: 0, skipped: 0, errors: 0 };

    const priority = (host: DiscoveredHost): number => {
      if (host.kubernetes) {
        switch (host.kubernetes.entity) {
          case "node":
            return 4;
          case "workload":
            return 5;
          case "cluster":
            // The cluster host carries the module snapshot; run it after the
            // asset-backed nodes and workloads so pod placement can be linked.
            return 9;
          default:
            return 8;
        }
      }
      switch (host.vmware?.entity) {
        case "vcenter":
          return 0;
        case "datacenter":
          return 1;
        case "cluster":
          return 2;
        case "datastore":
          return 3;
        case "hypervisor":
          return 4;
        case "virtual_machine":
          return 5;
        default:
          if (host.vmware?.datastore && !host.assetTypeSlug) return 3;
          if (host.vmware?.hypervisor) return 4;
          return 6;
      }
    };
    const orderedHosts = [...hosts].sort((a, b) => priority(a) - priority(b));

    for (const host of orderedHosts) {
      if (controller.signal.aborted || (await isCancelled())) {
        controller.abort();
        break;
      }
      const outcome = await applyHost(jobId, integration, host, mode, settings.allowOverwriteManualFields);
      if (outcome.assetId) seen.add(outcome.assetId);
      if (outcome.action === "created") counters.created += 1;
      else if (outcome.action === "updated") counters.updated += 1;
      else if (outcome.action === "skipped" || outcome.action === "unchanged") counters.skipped += 1;
      else if (outcome.action === "error") counters.errors += 1;
    }

    const cancelled = controller.signal.aborted || (await isCancelled());
    const staleCount = cancelled ? 0 : await markStale(jobId, integration.id, seen, dryRun);
    const status = cancelled ? "cancelled" : counters.errors > 0 ? "partially_completed" : "completed";
    const summary = {
      mode,
      hosts: hosts.length,
      created: counters.created,
      updated: counters.updated,
      skipped: counters.skipped,
      errors: counters.errors,
      stale: staleCount,
    };

    await prisma.discoveryJob.update({
      where: { id: jobId },
      data: {
        status,
        finishedAt: new Date(),
        discoveredCount: hosts.length,
        createdCount: counters.created,
        updatedCount: counters.updated,
        skippedCount: counters.skipped + staleCount,
        errorCount: counters.errors,
        summary,
      },
    });

    if (status !== "cancelled") {
      await prisma.integration.update({
        where: { id: integration.id },
        data: dryRun
          ? { connectionStatus: "connected", lastTestedAt: new Date() }
          : { connectionStatus: "connected", lastSyncAt: new Date() },
      });
    }

    if (cancelled) {
      await notify("warning", "Discovery cancelled", `${integration.name} was cancelled before completion.`, `/discovery?job=${jobId}`);
    } else if (counters.errors > 0) {
      await notify(
        "warning",
        "Discovery partially completed",
        `${integration.name}: ${counters.created} created, ${counters.updated} updated, ${counters.errors} error(s).`,
        `/discovery?job=${jobId}`,
      );
    } else {
      await notify(
        "success",
        dryRun ? "Discovery preview completed" : "Discovery completed",
        `${integration.name}: ${counters.created} created, ${counters.updated} updated, ${staleCount} stale.`,
        `/discovery?job=${jobId}`,
      );
    }
  } catch (error) {
    if (controller.signal.aborted || (await isCancelled())) {
      await prisma.discoveryJob.update({
        where: { id: jobId },
        data: { status: "cancelled", finishedAt: new Date() },
      });
      await notify("warning", "Discovery cancelled", `${integration.name} was cancelled.`, `/discovery?job=${jobId}`);
      return;
    }
    const message = error instanceof Error ? error.message : "Discovery job failed";
    logger.error({ err: error, jobId, integrationId: integration.id }, "Discovery job failed");
    await prisma.discoveryJob.update({
      where: { id: jobId },
      data: {
        status: "failed",
        finishedAt: new Date(),
        errorCount: { increment: 1 },
        errorDetails: { message },
      },
    });
    await prisma.integration.update({
      where: { id: integration.id },
      data: { connectionStatus: "failed", lastTestedAt: new Date() },
    });
    await notify("error", "Discovery failed", `${integration.name}: ${message}`, `/discovery?job=${jobId}`);
  }
}
