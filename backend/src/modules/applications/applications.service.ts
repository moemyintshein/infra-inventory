import type { Prisma } from "@prisma/client";
import type { Request } from "express";
import { buildMeta, type ListMeta } from "@infravault/shared";
import { prisma } from "../../lib/prisma";
import { BadRequestError, ConflictError, NotFoundError } from "../../lib/errors";
import { recordAudit, diffFields, type AuditActor } from "../../lib/audit";
import { buildOrderBy, contains, type OrderBy } from "../../lib/query";
import { tagsForEntities, type TagSummary } from "../tags/tags.service";

const applicationInclude = {
  environment: true,
  servers: {
    include: {
      asset: {
        select: {
          id: true,
          hostname: true,
          displayName: true,
          primaryIp: true,
          status: true,
          assetType: { select: { name: true, category: true } },
        },
      },
      environment: { select: { id: true, name: true } },
    },
    orderBy: { createdAt: "asc" },
  },
  urls: { orderBy: { isPrimary: "desc" } },
  dependencies: { include: { dependsOn: { select: { id: true, name: true, code: true, status: true, criticality: true } } } },
  dependents: { include: { application: { select: { id: true, name: true, code: true, status: true, criticality: true } } } },
  webServices: { orderBy: { name: "asc" } },
  _count: { select: { servers: true } },
} satisfies Prisma.ApplicationInclude;

export type ApplicationDetail = Prisma.ApplicationGetPayload<{ include: typeof applicationInclude }> & {
  tags: TagSummary[];
};

const SORTABLE = ["name", "code", "status", "criticality", "createdAt", "updatedAt"];

export interface ApplicationFilters {
  page: number;
  pageSize: number;
  sort?: string;
  q?: string;
  environmentId?: string;
  status?: string;
  criticality?: string;
  category?: string;
  owner?: string;
}

export async function listApplications(filters: ApplicationFilters): Promise<{ items: ApplicationDetail[]; meta: ListMeta }> {
  const where: Prisma.ApplicationWhereInput = {
    deletedAt: null,
    ...(filters.environmentId ? { environmentId: filters.environmentId } : {}),
    ...(filters.status ? { status: filters.status as never } : {}),
    ...(filters.criticality ? { criticality: filters.criticality as never } : {}),
    ...(filters.category ? { category: contains(filters.category) } : {}),
    ...(filters.owner
      ? { OR: [{ businessOwner: contains(filters.owner) }, { technicalOwner: contains(filters.owner) }, { ownerEmail: contains(filters.owner) }] }
      : {}),
    ...(filters.q
      ? {
          OR: [
            { name: contains(filters.q) },
            { code: contains(filters.q) },
            { description: contains(filters.q) },
            { businessOwner: contains(filters.q) },
            { technicalOwner: contains(filters.q) },
          ],
        }
      : {}),
  };

  const orderBy: OrderBy = buildOrderBy(filters.sort, SORTABLE, { name: "asc" });

  const [total, items] = await prisma.$transaction([
    prisma.application.count({ where }),
    prisma.application.findMany({
      where,
      include: applicationInclude,
      orderBy,
      skip: (filters.page - 1) * filters.pageSize,
      take: filters.pageSize,
    }),
  ]);

  const tagMap = await tagsForEntities("application", items.map((item) => item.id));
  return {
    items: items.map((item) => ({ ...item, tags: tagMap.get(item.id) ?? [] })),
    meta: buildMeta(total, filters.page, filters.pageSize),
  };
}

export async function getApplication(id: string): Promise<ApplicationDetail> {
  const application = await prisma.application.findFirst({ where: { id, deletedAt: null }, include: applicationInclude });
  if (!application) throw new NotFoundError("Application");
  const tagMap = await tagsForEntities("application", [application.id]);
  return { ...application, tags: tagMap.get(application.id) ?? [] };
}

const AUDITED_FIELDS = [
  "name",
  "code",
  "description",
  "category",
  "environmentId",
  "businessOwner",
  "technicalOwner",
  "ownerEmail",
  "ownerPhone",
  "criticality",
  "productionUrl",
  "uatUrl",
  "sitUrl",
  "status",
];

export async function createApplication(input: Record<string, unknown>, actor: AuditActor, req: Request) {
  const existing = await prisma.application.findUnique({ where: { code: input.code as string } });
  if (existing) throw new ConflictError(`An application with code ${input.code as string} already exists`);

  const application = await prisma.application.create({
    data: {
      name: input.name as string,
      code: input.code as string,
      description: (input.description as string) ?? null,
      category: (input.category as string) ?? null,
      environmentId: (input.environmentId as string | null) ?? null,
      businessOwner: (input.businessOwner as string) ?? null,
      technicalOwner: (input.technicalOwner as string) ?? null,
      ownerEmail: (input.ownerEmail as string) ?? null,
      ownerPhone: (input.ownerPhone as string) ?? null,
      criticality: (input.criticality as never) ?? "medium",
      productionUrl: (input.productionUrl as string) ?? null,
      uatUrl: (input.uatUrl as string) ?? null,
      sitUrl: (input.sitUrl as string) ?? null,
      status: (input.status as never) ?? "active",
    },
    include: applicationInclude,
  });

  await recordAudit({
    action: "application.created",
    entityType: "application",
    entityId: application.id,
    changes: { name: application.name, code: application.code },
    actor,
    req,
  });
  return application;
}

export async function updateApplication(id: string, input: Record<string, unknown>, actor: AuditActor, req: Request) {
  const existing = await prisma.application.findFirst({ where: { id, deletedAt: null } });
  if (!existing) throw new NotFoundError("Application");

  if (input.code && input.code !== existing.code) {
    const duplicate = await prisma.application.findUnique({ where: { code: input.code as string } });
    if (duplicate) throw new ConflictError("An application with this code already exists");
  }

  const data: Prisma.ApplicationUncheckedUpdateInput = {
    ...(input.name !== undefined ? { name: input.name as string } : {}),
    ...(input.code !== undefined ? { code: input.code as string } : {}),
    ...(input.description !== undefined ? { description: (input.description as string) ?? null } : {}),
    ...(input.category !== undefined ? { category: (input.category as string) ?? null } : {}),
    ...(input.environmentId !== undefined ? { environmentId: input.environmentId as string | null } : {}),
    ...(input.businessOwner !== undefined ? { businessOwner: (input.businessOwner as string) ?? null } : {}),
    ...(input.technicalOwner !== undefined ? { technicalOwner: (input.technicalOwner as string) ?? null } : {}),
    ...(input.ownerEmail !== undefined ? { ownerEmail: (input.ownerEmail as string) ?? null } : {}),
    ...(input.ownerPhone !== undefined ? { ownerPhone: (input.ownerPhone as string) ?? null } : {}),
    ...(input.criticality !== undefined ? { criticality: input.criticality as never } : {}),
    ...(input.productionUrl !== undefined ? { productionUrl: (input.productionUrl as string) ?? null } : {}),
    ...(input.uatUrl !== undefined ? { uatUrl: (input.uatUrl as string) ?? null } : {}),
    ...(input.sitUrl !== undefined ? { sitUrl: (input.sitUrl as string) ?? null } : {}),
    ...(input.status !== undefined ? { status: input.status as never } : {}),
  };

  const updated = await prisma.application.update({ where: { id }, data, include: applicationInclude });
  const changes = diffFields(existing as unknown as Record<string, unknown>, { ...existing, ...data } as unknown as Record<string, unknown>, AUDITED_FIELDS);
  if (Object.keys(changes).length > 0) {
    await recordAudit({ action: "application.updated", entityType: "application", entityId: id, changes, actor, req });
  }
  return updated;
}

export async function deleteApplication(id: string, actor: AuditActor, req: Request) {
  const existing = await prisma.application.findFirst({ where: { id, deletedAt: null } });
  if (!existing) throw new NotFoundError("Application");
  await prisma.application.update({ where: { id }, data: { deletedAt: new Date(), status: "decommissioned" } });
  await recordAudit({ action: "application.deleted", entityType: "application", entityId: id, changes: { code: existing.code }, actor, req });
}

export async function addApplicationServer(
  applicationId: string,
  input: { assetId: string; role: string; environmentId?: string | null; notes?: string },
  actor: AuditActor,
  req: Request,
) {
  await getApplication(applicationId);
  const asset = await prisma.asset.findFirst({ where: { id: input.assetId, deletedAt: null } });
  if (!asset) throw new BadRequestError("The selected asset does not exist");

  const existing = await prisma.applicationServer.findFirst({
    where: { applicationId, assetId: input.assetId, role: input.role },
  });
  if (existing) throw new ConflictError("This asset is already linked to the application with that role");

  const link = await prisma.applicationServer.create({
    data: {
      applicationId,
      assetId: input.assetId,
      role: input.role,
      environmentId: input.environmentId ?? null,
      notes: input.notes ?? null,
    },
    include: { asset: { select: { id: true, hostname: true, primaryIp: true, status: true } } },
  });
  await recordAudit({
    action: "application.server_linked",
    entityType: "application",
    entityId: applicationId,
    changes: { assetId: input.assetId, role: input.role },
    actor,
    req,
  });
  return link;
}

export async function removeApplicationServer(applicationId: string, linkId: string, actor: AuditActor, req: Request) {
  const link = await prisma.applicationServer.findFirst({ where: { id: linkId, applicationId } });
  if (!link) throw new NotFoundError("Application server link");
  await prisma.applicationServer.delete({ where: { id: linkId } });
  await recordAudit({
    action: "application.server_unlinked",
    entityType: "application",
    entityId: applicationId,
    changes: { assetId: link.assetId },
    actor,
    req,
  });
}

export async function addApplicationUrl(
  applicationId: string,
  input: { url: string; label?: string; type: string; isPrimary?: boolean },
  actor: AuditActor,
  req: Request,
) {
  await getApplication(applicationId);
  if (input.isPrimary) {
    await prisma.applicationURL.updateMany({ where: { applicationId }, data: { isPrimary: false } });
  }
  const url = await prisma.applicationURL.create({
    data: { applicationId, url: input.url, label: input.label ?? null, type: input.type, isPrimary: input.isPrimary ?? false },
  });
  await recordAudit({ action: "application.url_added", entityType: "application", entityId: applicationId, changes: { url: input.url }, actor, req });
  return url;
}

export async function removeApplicationUrl(applicationId: string, urlId: string, actor: AuditActor, req: Request) {
  const url = await prisma.applicationURL.findFirst({ where: { id: urlId, applicationId } });
  if (!url) throw new NotFoundError("Application URL");
  await prisma.applicationURL.delete({ where: { id: urlId } });
  await recordAudit({ action: "application.url_removed", entityType: "application", entityId: applicationId, changes: { url: url.url }, actor, req });
}

export async function addApplicationDependency(
  applicationId: string,
  input: { dependsOnApplicationId: string; dependencyType?: string; criticality: string; verified?: boolean; notes?: string },
  actor: AuditActor,
  req: Request,
) {
  await getApplication(applicationId);
  if (applicationId === input.dependsOnApplicationId) {
    throw new BadRequestError("An application cannot depend on itself");
  }
  const target = await prisma.application.findFirst({ where: { id: input.dependsOnApplicationId, deletedAt: null } });
  if (!target) throw new BadRequestError("The selected dependency does not exist");

  // Reject cycles that would make dependency traversal meaningless.
  const reverse = await prisma.applicationDependency.findFirst({
    where: { applicationId: input.dependsOnApplicationId, dependsOnApplicationId: applicationId },
  });
  if (reverse) throw new ConflictError("This dependency would create a circular reference");

  const existing = await prisma.applicationDependency.findFirst({
    where: { applicationId, dependsOnApplicationId: input.dependsOnApplicationId },
  });
  if (existing) throw new ConflictError("This dependency already exists");

  const dependency = await prisma.applicationDependency.create({
    data: {
      applicationId,
      dependsOnApplicationId: input.dependsOnApplicationId,
      dependencyType: input.dependencyType ?? "depends_on",
      criticality: input.criticality as never,
      verified: input.verified ?? false,
      notes: input.notes ?? null,
    },
    include: { dependsOn: { select: { id: true, name: true, code: true } } },
  });
  await recordAudit({
    action: "application.dependency_added",
    entityType: "application",
    entityId: applicationId,
    changes: { dependsOnApplicationId: input.dependsOnApplicationId },
    actor,
    req,
  });
  return dependency;
}

export async function removeApplicationDependency(applicationId: string, dependencyId: string, actor: AuditActor, req: Request) {
  const dependency = await prisma.applicationDependency.findFirst({ where: { id: dependencyId, applicationId } });
  if (!dependency) throw new NotFoundError("Dependency");
  await prisma.applicationDependency.delete({ where: { id: dependencyId } });
  await recordAudit({
    action: "application.dependency_removed",
    entityType: "application",
    entityId: applicationId,
    changes: { dependsOnApplicationId: dependency.dependsOnApplicationId },
    actor,
    req,
  });
}
