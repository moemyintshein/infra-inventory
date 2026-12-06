import type { Prisma, SavedView } from "@prisma/client";
import type { Request } from "express";
import { prisma } from "../../lib/prisma";
import { BadRequestError, ForbiddenError, NotFoundError } from "../../lib/errors";
import { recordAudit, type AuditActor } from "../../lib/audit";
import type { SavedViewCreateInput, SavedViewUpdateInput } from "@infravault/shared";

export interface SavedViewOutput {
  id: string;
  userId: string;
  scope: string;
  name: string;
  filters: Record<string, unknown>;
  sort: string | null;
  columns: string[] | null;
  isShared: boolean;
  isDefault: boolean;
  isOwner: boolean;
  createdAt: Date;
  updatedAt: Date;
  owner?: { id: string; firstName: string; lastName: string; email: string };
}

type SavedViewRow = SavedView & {
  user?: { id: string; firstName: string; lastName: string; email: string };
};

function serialize(row: SavedViewRow, viewerId: string): SavedViewOutput {
  return {
    id: row.id,
    userId: row.userId,
    scope: row.scope,
    name: row.name,
    filters: (row.filters ?? {}) as Record<string, unknown>,
    sort: row.sort,
    columns: Array.isArray(row.columns) ? (row.columns as string[]) : null,
    isShared: row.isShared,
    isDefault: row.isDefault,
    isOwner: row.userId === viewerId,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    ...(row.user ? { owner: row.user } : {}),
  };
}

export async function listSavedViews(userId: string, scope: string): Promise<SavedViewOutput[]> {
  const rows = await prisma.savedView.findMany({
    where: { scope, OR: [{ userId }, { isShared: true }] },
    include: { user: { select: { id: true, firstName: true, lastName: true, email: true } } },
    orderBy: [{ isDefault: "desc" }, { name: "asc" }],
  });
  return rows.map((row) => serialize(row, userId));
}

export async function createSavedView(
  userId: string,
  input: SavedViewCreateInput,
  req: Request,
): Promise<SavedViewOutput> {
  const duplicate = await prisma.savedView.findFirst({
    where: { userId, scope: input.scope, name: input.name },
  });
  if (duplicate) throw new BadRequestError("A view with this name already exists");

  const view = await prisma.$transaction(async (tx) => {
    if (input.isDefault) {
      await tx.savedView.updateMany({ where: { userId, scope: input.scope }, data: { isDefault: false } });
    }
    return tx.savedView.create({
      data: {
        userId,
        scope: input.scope,
        name: input.name,
        filters: (input.filters ?? {}) as Prisma.InputJsonValue,
        sort: input.sort ?? null,
        columns: (input.columns ?? undefined) as Prisma.InputJsonValue | undefined,
        isShared: input.isShared ?? false,
        isDefault: input.isDefault ?? false,
      },
      include: { user: { select: { id: true, firstName: true, lastName: true, email: true } } },
    });
  });

  await recordAudit({
    action: "saved_view.created",
    entityType: "savedView",
    entityId: view.id,
    changes: { name: view.name, scope: view.scope, shared: view.isShared },
    actor: { id: userId, email: req.user!.email },
    req,
  });
  return serialize(view, userId);
}

async function findOwnedView(id: string, userId: string): Promise<SavedView> {
  const view = await prisma.savedView.findUnique({ where: { id } });
  if (!view) throw new NotFoundError("Saved view");
  if (view.userId !== userId) throw new ForbiddenError("Only the owner can change this view");
  return view;
}

export async function updateSavedView(
  id: string,
  userId: string,
  input: SavedViewUpdateInput,
  actor: AuditActor,
  req: Request,
): Promise<SavedViewOutput> {
  const existing = await findOwnedView(id, userId);
  if (input.name && input.name !== existing.name) {
    const duplicate = await prisma.savedView.findFirst({
      where: { userId, scope: existing.scope, name: input.name, id: { not: id } },
    });
    if (duplicate) throw new BadRequestError("A view with this name already exists");
  }

  const view = await prisma.$transaction(async (tx) => {
    if (input.isDefault) {
      await tx.savedView.updateMany({ where: { userId, scope: existing.scope, id: { not: id } }, data: { isDefault: false } });
    }
    return tx.savedView.update({
      where: { id },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.filters !== undefined ? { filters: input.filters as Prisma.InputJsonValue } : {}),
        ...(input.sort !== undefined ? { sort: input.sort } : {}),
        ...(input.columns !== undefined
          ? { columns: (input.columns ?? undefined) as Prisma.InputJsonValue | undefined }
          : {}),
        ...(input.isShared !== undefined ? { isShared: input.isShared } : {}),
        ...(input.isDefault !== undefined ? { isDefault: input.isDefault } : {}),
      },
      include: { user: { select: { id: true, firstName: true, lastName: true, email: true } } },
    });
  });

  await recordAudit({
    action: "saved_view.updated",
    entityType: "savedView",
    entityId: id,
    changes: input,
    actor,
    req,
  });
  return serialize(view, userId);
}

export async function deleteSavedView(id: string, userId: string, actor: AuditActor, req: Request): Promise<void> {
  const existing = await findOwnedView(id, userId);
  await prisma.savedView.delete({ where: { id } });
  await recordAudit({
    action: "saved_view.deleted",
    entityType: "savedView",
    entityId: id,
    changes: { name: existing.name, scope: existing.scope },
    actor,
    req,
  });
}
