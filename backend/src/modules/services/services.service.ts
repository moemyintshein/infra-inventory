import type { Prisma } from "@prisma/client";
import type { Request } from "express";
import { buildMeta, type ListMeta } from "@infravault/shared";
import { prisma } from "../../lib/prisma";
import { BadRequestError, ConflictError, NotFoundError } from "../../lib/errors";
import { recordAudit, type AuditActor } from "../../lib/audit";
import { buildOrderBy, contains } from "../../lib/query";

// ---------------------------------------------------------------------------
// Service catalogue
// ---------------------------------------------------------------------------

export async function listServices(filters: { q?: string; serviceType?: string }) {
  return prisma.service.findMany({
    where: {
      ...(filters.serviceType ? { serviceType: contains(filters.serviceType) } : {}),
      ...(filters.q ? { OR: [{ name: contains(filters.q) }, { displayName: contains(filters.q) }, { vendor: contains(filters.q) }] } : {}),
    },
    include: { _count: { select: { assetServices: true } } },
    orderBy: { name: "asc" },
  });
}

export async function createService(input: Record<string, unknown>, actor: AuditActor, req: Request) {
  const duplicate = await prisma.service.findFirst({
    where: { name: input.name as string, version: (input.version as string) ?? null },
  });
  if (duplicate) throw new ConflictError("A service with this name and version already exists");

  const service = await prisma.service.create({
    data: {
      name: input.name as string,
      displayName: (input.displayName as string) ?? null,
      serviceType: (input.serviceType as string) ?? null,
      vendor: (input.vendor as string) ?? null,
      version: (input.version as string) ?? null,
      description: (input.description as string) ?? null,
    },
  });
  await recordAudit({ action: "service.created", entityType: "service", entityId: service.id, changes: { name: service.name }, actor, req });
  return service;
}

export async function updateService(id: string, input: Record<string, unknown>, actor: AuditActor, req: Request) {
  const existing = await prisma.service.findUnique({ where: { id } });
  if (!existing) throw new NotFoundError("Service");
  const service = await prisma.service.update({
    where: { id },
    data: {
      ...(input.name !== undefined ? { name: input.name as string } : {}),
      ...(input.displayName !== undefined ? { displayName: (input.displayName as string) ?? null } : {}),
      ...(input.serviceType !== undefined ? { serviceType: (input.serviceType as string) ?? null } : {}),
      ...(input.vendor !== undefined ? { vendor: (input.vendor as string) ?? null } : {}),
      ...(input.version !== undefined ? { version: (input.version as string) ?? null } : {}),
      ...(input.description !== undefined ? { description: (input.description as string) ?? null } : {}),
    },
  });
  await recordAudit({ action: "service.updated", entityType: "service", entityId: id, changes: input, actor, req });
  return service;
}

export async function deleteService(id: string, actor: AuditActor, req: Request) {
  const existing = await prisma.service.findUnique({ where: { id }, include: { _count: { select: { assetServices: true } } } });
  if (!existing) throw new NotFoundError("Service");
  if (existing._count.assetServices > 0) {
    throw new ConflictError("This service is installed on assets. Remove those assignments first.");
  }
  await prisma.service.delete({ where: { id } });
  await recordAudit({ action: "service.deleted", entityType: "service", entityId: id, changes: { name: existing.name }, actor, req });
}

// ---------------------------------------------------------------------------
// Services installed on assets
// ---------------------------------------------------------------------------

export interface AssetServiceFilters {
  page: number;
  pageSize: number;
  q?: string;
  assetId?: string;
  serviceId?: string;
  runningStatus?: string;
  source?: string;
}

export async function listAssetServices(filters: AssetServiceFilters): Promise<{ items: unknown[]; meta: ListMeta }> {
  const where: Prisma.AssetServiceWhereInput = {
    ...(filters.assetId ? { assetId: filters.assetId } : {}),
    ...(filters.serviceId ? { serviceId: filters.serviceId } : {}),
    ...(filters.runningStatus ? { runningStatus: filters.runningStatus as never } : {}),
    ...(filters.source ? { source: filters.source as never } : {}),
    ...(filters.q
      ? {
          OR: [
            { service: { name: contains(filters.q) } },
            { service: { displayName: contains(filters.q) } },
            { processName: contains(filters.q) },
            { asset: { hostname: contains(filters.q) } },
          ],
        }
      : {}),
    asset: { deletedAt: null },
  };

  const [total, items] = await prisma.$transaction([
    prisma.assetService.count({ where }),
    prisma.assetService.findMany({
      where,
      include: {
        asset: { select: { id: true, hostname: true, displayName: true, primaryIp: true } },
        service: true,
      },
      orderBy: [{ assetId: "asc" }, { createdAt: "asc" }],
      skip: (filters.page - 1) * filters.pageSize,
      take: filters.pageSize,
    }),
  ]);
  return { items, meta: buildMeta(total, filters.page, filters.pageSize) };
}

export async function createAssetService(input: Record<string, unknown>, actor: AuditActor, req: Request) {
  const [asset, service] = await Promise.all([
    prisma.asset.findFirst({ where: { id: input.assetId as string, deletedAt: null } }),
    prisma.service.findUnique({ where: { id: input.serviceId as string } }),
  ]);
  if (!asset) throw new BadRequestError("The selected asset does not exist");
  if (!service) throw new BadRequestError("The selected service does not exist");

  const duplicate = await prisma.assetService.findFirst({
    where: { assetId: asset.id, serviceId: service.id },
  });
  if (duplicate) throw new ConflictError("This service is already recorded on the asset");

  const link = await prisma.assetService.create({
    data: {
      assetId: asset.id,
      serviceId: service.id,
      startupType: (input.startupType as never) ?? "unknown",
      runningStatus: (input.runningStatus as never) ?? "unknown",
      processName: (input.processName as string) ?? null,
      version: (input.version as string) ?? null,
      source: (input.source as never) ?? "manual",
      lastDiscoveredAt: (input.source as string) && input.source !== "manual" ? new Date() : null,
    },
    include: { asset: { select: { id: true, hostname: true } }, service: true },
  });
  await recordAudit({
    action: "service.assigned",
    entityType: "assetService",
    entityId: link.id,
    changes: { assetId: asset.id, serviceId: service.id },
    actor,
    req,
  });
  return link;
}

export async function updateAssetService(id: string, input: Record<string, unknown>, actor: AuditActor, req: Request) {
  const existing = await prisma.assetService.findUnique({ where: { id } });
  if (!existing) throw new NotFoundError("Asset service");
  const link = await prisma.assetService.update({
    where: { id },
    data: {
      ...(input.startupType !== undefined ? { startupType: input.startupType as never } : {}),
      ...(input.runningStatus !== undefined ? { runningStatus: input.runningStatus as never } : {}),
      ...(input.processName !== undefined ? { processName: (input.processName as string) ?? null } : {}),
      ...(input.version !== undefined ? { version: (input.version as string) ?? null } : {}),
      ...(input.source !== undefined ? { source: input.source as never } : {}),
    },
    include: { asset: { select: { id: true, hostname: true } }, service: true },
  });
  await recordAudit({ action: "service.assignment_updated", entityType: "assetService", entityId: id, changes: input, actor, req });
  return link;
}

export async function deleteAssetService(id: string, actor: AuditActor, req: Request) {
  const existing = await prisma.assetService.findUnique({ where: { id } });
  if (!existing) throw new NotFoundError("Asset service");
  await prisma.assetService.delete({ where: { id } });
  await recordAudit({
    action: "service.unassigned",
    entityType: "assetService",
    entityId: id,
    changes: { assetId: existing.assetId, serviceId: existing.serviceId },
    actor,
    req,
  });
}

// ---------------------------------------------------------------------------
// Ports
// ---------------------------------------------------------------------------

export interface PortFilters {
  page: number;
  pageSize: number;
  q?: string;
  portNumber?: number;
  protocol?: string;
  serviceName?: string;
  source?: string;
  assetId?: string;
  listeningStatus?: string;
  isFirewallRule?: boolean;
}

const PORT_SORTABLE = ["portNumber", "protocol", "serviceName", "createdAt"];

export async function listPorts(filters: PortFilters): Promise<{ items: unknown[]; meta: ListMeta }> {
  const where: Prisma.PortWhereInput = {
    ...(filters.portNumber ? { portNumber: filters.portNumber } : {}),
    ...(filters.protocol ? { protocol: filters.protocol as never } : {}),
    ...(filters.serviceName ? { serviceName: contains(filters.serviceName) } : {}),
    ...(filters.source ? { source: filters.source as never } : {}),
    ...(filters.assetId ? { assetId: filters.assetId } : {}),
    ...(filters.listeningStatus ? { listeningStatus: filters.listeningStatus as never } : {}),
    ...(filters.isFirewallRule === undefined ? {} : { isFirewallRule: filters.isFirewallRule }),
    ...(filters.q
      ? {
          OR: [
            { serviceName: contains(filters.q) },
            { processName: contains(filters.q) },
            { bindAddress: contains(filters.q) },
            { description: contains(filters.q) },
            { asset: { hostname: contains(filters.q) } },
          ],
        }
      : {}),
    asset: { deletedAt: null },
  };

  const [total, items] = await prisma.$transaction([
    prisma.port.count({ where }),
    prisma.port.findMany({
      where,
      include: {
        asset: { select: { id: true, hostname: true, displayName: true, primaryIp: true, assetType: { select: { name: true } } } },
      },
      orderBy: buildOrderBy(undefined, PORT_SORTABLE, { portNumber: "asc" }),
      skip: (filters.page - 1) * filters.pageSize,
      take: filters.pageSize,
    }),
  ]);
  return { items, meta: buildMeta(total, filters.page, filters.pageSize) };
}

export async function createPort(input: Record<string, unknown>, actor: AuditActor, req: Request) {
  const asset = await prisma.asset.findFirst({ where: { id: input.assetId as string, deletedAt: null } });
  if (!asset) throw new BadRequestError("The selected asset does not exist");

  const duplicate = await prisma.port.findFirst({
    where: {
      assetId: asset.id,
      portNumber: input.portNumber as number,
      protocol: (input.protocol as never) ?? "tcp",
      bindAddress: (input.bindAddress as string) ?? "0.0.0.0",
    },
  });
  if (duplicate) throw new ConflictError("This port is already recorded for the asset");

  const port = await prisma.port.create({
    data: {
      assetId: asset.id,
      portNumber: input.portNumber as number,
      protocol: (input.protocol as never) ?? "tcp",
      listeningStatus: (input.listeningStatus as never) ?? "unknown",
      processName: (input.processName as string) ?? null,
      serviceName: (input.serviceName as string) ?? null,
      bindAddress: (input.bindAddress as string) ?? "0.0.0.0",
      description: (input.description as string) ?? null,
      source: (input.source as never) ?? "manual",
      isFirewallRule: (input.isFirewallRule as boolean) ?? false,
      lastDiscoveredAt: (input.source as string) && input.source !== "manual" ? new Date() : null,
    },
    include: { asset: { select: { id: true, hostname: true } } },
  });
  await recordAudit({
    action: "port.created",
    entityType: "port",
    entityId: port.id,
    changes: { assetId: asset.id, portNumber: port.portNumber, protocol: port.protocol },
    actor,
    req,
  });
  return port;
}

export async function updatePort(id: string, input: Record<string, unknown>, actor: AuditActor, req: Request) {
  const existing = await prisma.port.findUnique({ where: { id } });
  if (!existing) throw new NotFoundError("Port");
  const port = await prisma.port.update({
    where: { id },
    data: {
      ...(input.portNumber !== undefined ? { portNumber: input.portNumber as number } : {}),
      ...(input.protocol !== undefined ? { protocol: input.protocol as never } : {}),
      ...(input.listeningStatus !== undefined ? { listeningStatus: input.listeningStatus as never } : {}),
      ...(input.processName !== undefined ? { processName: (input.processName as string) ?? null } : {}),
      ...(input.serviceName !== undefined ? { serviceName: (input.serviceName as string) ?? null } : {}),
      ...(input.bindAddress !== undefined ? { bindAddress: input.bindAddress as string } : {}),
      ...(input.description !== undefined ? { description: (input.description as string) ?? null } : {}),
      ...(input.source !== undefined ? { source: input.source as never } : {}),
      ...(input.isFirewallRule !== undefined ? { isFirewallRule: input.isFirewallRule as boolean } : {}),
    },
    include: { asset: { select: { id: true, hostname: true } } },
  });
  await recordAudit({ action: "port.updated", entityType: "port", entityId: id, changes: input, actor, req });
  return port;
}

export async function deletePort(id: string, actor: AuditActor, req: Request) {
  const existing = await prisma.port.findUnique({ where: { id } });
  if (!existing) throw new NotFoundError("Port");
  await prisma.port.delete({ where: { id } });
  await recordAudit({
    action: "port.deleted",
    entityType: "port",
    entityId: id,
    changes: { portNumber: existing.portNumber, protocol: existing.protocol },
    actor,
    req,
  });
}

// ---------------------------------------------------------------------------
// Web services
// ---------------------------------------------------------------------------

export async function listWebServices(filters: { q?: string; applicationId?: string; protocol?: string; environmentId?: string }) {
  return prisma.webService.findMany({
    where: {
      ...(filters.applicationId ? { applicationId: filters.applicationId } : {}),
      ...(filters.protocol ? { protocol: filters.protocol } : {}),
      ...(filters.environmentId ? { environmentId: filters.environmentId } : {}),
      ...(filters.q
        ? { OR: [{ name: contains(filters.q) }, { url: contains(filters.q) }, { path: contains(filters.q) }] }
        : {}),
    },
    include: {
      application: { select: { id: true, name: true, code: true } },
      asset: { select: { id: true, hostname: true } },
      environment: { select: { id: true, name: true } },
    },
    orderBy: { name: "asc" },
  });
}

export async function createWebService(input: Record<string, unknown>, actor: AuditActor, req: Request) {
  const service = await prisma.webService.create({
    data: {
      name: input.name as string,
      applicationId: (input.applicationId as string | null) ?? null,
      assetId: (input.assetId as string | null) ?? null,
      url: input.url as string,
      protocol: (input.protocol as string) ?? "https",
      port: (input.port as number) ?? null,
      path: (input.path as string) ?? null,
      authType: (input.authType as string) ?? null,
      environmentId: (input.environmentId as string | null) ?? null,
      status: (input.status as string) ?? "active",
      description: (input.description as string) ?? null,
    },
    include: { application: { select: { id: true, name: true } }, asset: { select: { id: true, hostname: true } } },
  });
  await recordAudit({ action: "web_service.created", entityType: "webService", entityId: service.id, changes: { name: service.name, url: service.url }, actor, req });
  return service;
}

export async function updateWebService(id: string, input: Record<string, unknown>, actor: AuditActor, req: Request) {
  const existing = await prisma.webService.findUnique({ where: { id } });
  if (!existing) throw new NotFoundError("Web service");
  const service = await prisma.webService.update({
    where: { id },
    data: {
      ...(input.name !== undefined ? { name: input.name as string } : {}),
      ...(input.applicationId !== undefined ? { applicationId: input.applicationId as string | null } : {}),
      ...(input.assetId !== undefined ? { assetId: input.assetId as string | null } : {}),
      ...(input.url !== undefined ? { url: input.url as string } : {}),
      ...(input.protocol !== undefined ? { protocol: input.protocol as string } : {}),
      ...(input.port !== undefined ? { port: (input.port as number) ?? null } : {}),
      ...(input.path !== undefined ? { path: (input.path as string) ?? null } : {}),
      ...(input.authType !== undefined ? { authType: (input.authType as string) ?? null } : {}),
      ...(input.environmentId !== undefined ? { environmentId: input.environmentId as string | null } : {}),
      ...(input.status !== undefined ? { status: input.status as string } : {}),
      ...(input.description !== undefined ? { description: (input.description as string) ?? null } : {}),
    },
    include: { application: { select: { id: true, name: true } }, asset: { select: { id: true, hostname: true } } },
  });
  await recordAudit({ action: "web_service.updated", entityType: "webService", entityId: id, changes: input, actor, req });
  return service;
}

export async function deleteWebService(id: string, actor: AuditActor, req: Request) {
  const existing = await prisma.webService.findUnique({ where: { id } });
  if (!existing) throw new NotFoundError("Web service");
  await prisma.webService.delete({ where: { id } });
  await recordAudit({ action: "web_service.deleted", entityType: "webService", entityId: id, changes: { name: existing.name }, actor, req });
}
