import type { Prisma } from "@prisma/client";
import type { Request } from "express";
import { prisma } from "../../lib/prisma";
import { BadRequestError, ConflictError, NotFoundError } from "../../lib/errors";
import { recordAudit, type AuditActor } from "../../lib/audit";

const relationshipInclude = {
  sourceAsset: {
    select: { id: true, hostname: true, displayName: true, status: true, assetType: { select: { name: true, category: true } } },
  },
  targetAsset: {
    select: { id: true, hostname: true, displayName: true, status: true, assetType: { select: { name: true, category: true } } },
  },
  createdBy: { select: { id: true, email: true } },
} satisfies Prisma.AssetRelationshipInclude;

export async function listRelationships(filters: {
  assetId?: string;
  type?: string;
  verified?: boolean;
  source?: string;
  limit?: number;
}) {
  return prisma.assetRelationship.findMany({
    where: {
      ...(filters.type ? { type: filters.type as never } : {}),
      ...(filters.verified === undefined ? {} : { verified: filters.verified }),
      ...(filters.source ? { source: filters.source as never } : {}),
      ...(filters.assetId ? { OR: [{ sourceAssetId: filters.assetId }, { targetAssetId: filters.assetId }] } : {}),
      AND: [{ sourceAsset: { deletedAt: null } }, { targetAsset: { deletedAt: null } }],
    },
    include: relationshipInclude,
    orderBy: { createdAt: "desc" },
    take: filters.limit ?? 500,
  });
}

export async function createRelationship(input: Record<string, unknown>, actor: AuditActor, req: Request) {
  const sourceAssetId = input.sourceAssetId as string;
  const targetAssetId = input.targetAssetId as string;

  if (sourceAssetId === targetAssetId) throw new BadRequestError("An asset cannot be related to itself");

  const assets = await prisma.asset.findMany({
    where: { id: { in: [sourceAssetId, targetAssetId] }, deletedAt: null },
    select: { id: true },
  });
  if (assets.length !== 2) throw new BadRequestError("Both assets must exist and be active");

  const existing = await prisma.assetRelationship.findFirst({
    where: { sourceAssetId, targetAssetId, type: input.type as never },
  });
  if (existing) throw new ConflictError("This relationship already exists");

  const relationship = await prisma.assetRelationship.create({
    data: {
      sourceAssetId,
      targetAssetId,
      type: input.type as never,
      verified: (input.verified as boolean) ?? true,
      confidence: (input.confidence as number) ?? null,
      source: (input.source as never) ?? "manual",
      description: (input.description as string) ?? null,
      createdById: actor.id,
    },
    include: relationshipInclude,
  });

  await recordAudit({
    action: "relationship.created",
    entityType: "assetRelationship",
    entityId: relationship.id,
    changes: { sourceAssetId, targetAssetId, type: input.type, verified: relationship.verified },
    actor,
    req,
  });
  return relationship;
}

export async function updateRelationship(id: string, input: Record<string, unknown>, actor: AuditActor, req: Request) {
  const existing = await prisma.assetRelationship.findUnique({ where: { id } });
  if (!existing) throw new NotFoundError("Relationship");

  const relationship = await prisma.assetRelationship.update({
    where: { id },
    data: {
      ...(input.type !== undefined ? { type: input.type as never } : {}),
      ...(input.verified !== undefined ? { verified: input.verified as boolean } : {}),
      ...(input.confidence !== undefined ? { confidence: (input.confidence as number) ?? null } : {}),
      ...(input.description !== undefined ? { description: (input.description as string) ?? null } : {}),
    },
    include: relationshipInclude,
  });
  await recordAudit({ action: "relationship.updated", entityType: "assetRelationship", entityId: id, changes: input, actor, req });
  return relationship;
}

export async function deleteRelationship(id: string, actor: AuditActor, req: Request) {
  const existing = await prisma.assetRelationship.findUnique({ where: { id } });
  if (!existing) throw new NotFoundError("Relationship");
  await prisma.assetRelationship.delete({ where: { id } });
  await recordAudit({
    action: "relationship.deleted",
    entityType: "assetRelationship",
    entityId: id,
    changes: { sourceAssetId: existing.sourceAssetId, targetAssetId: existing.targetAssetId, type: existing.type },
    actor,
    req,
  });
}

export interface TopologyNodeData {
  label: string;
  hostname: string;
  category: string;
  status: string;
  assetType: string;
  depth: number;
}

export interface TopologyNode {
  id: string;
  position: { x: number; y: number };
  data: TopologyNodeData;
}

export interface TopologyEdge {
  id: string;
  source: string;
  target: string;
  label: string;
  data: { type: string; verified: boolean; confidence: number | null };
}

interface GraphResult {
  nodes: TopologyNode[];
  edges: TopologyEdge[];
  truncated: boolean;
}

/**
 * Builds a topology graph using a breadth-first traversal from either a root
 * asset or the entire relationship set. Layout is layered by traversal depth so
 * the client can render it directly with React Flow.
 */
export async function getTopology(params: { rootAssetId?: string; depth: number }): Promise<GraphResult> {
  const maxNodes = 300;
  const relationships = params.rootAssetId
    ? await collectNeighbourhood(params.rootAssetId, params.depth)
    : await prisma.assetRelationship.findMany({
        where: { AND: [{ sourceAsset: { deletedAt: null } }, { targetAsset: { deletedAt: null } }] },
        take: 500,
        orderBy: { createdAt: "desc" },
      });

  if (relationships.length === 0) return { nodes: [], edges: [], truncated: false };

  const assetIds = new Set<string>();
  for (const relationship of relationships) {
    assetIds.add(relationship.sourceAssetId);
    assetIds.add(relationship.targetAssetId);
  }

  const truncated = assetIds.size > maxNodes;
  const ids = [...assetIds].slice(0, maxNodes);
  const assets = await prisma.asset.findMany({
    where: { id: { in: ids }, deletedAt: null },
    select: {
      id: true,
      hostname: true,
      displayName: true,
      status: true,
      assetType: { select: { name: true, category: true } },
    },
  });

  const depthByAsset = new Map<string, number>();
  if (params.rootAssetId) {
    depthByAsset.set(params.rootAssetId, 0);
    for (let level = 0; level < params.depth; level += 1) {
      for (const relationship of relationships) {
        const sourceDepth = depthByAsset.get(relationship.sourceAssetId);
        const targetDepth = depthByAsset.get(relationship.targetAssetId);
        if (sourceDepth !== undefined && targetDepth === undefined) depthByAsset.set(relationship.targetAssetId, sourceDepth + 1);
        if (targetDepth !== undefined && sourceDepth === undefined) depthByAsset.set(relationship.sourceAssetId, targetDepth + 1);
      }
    }
  }

  const byDepth = new Map<number, string[]>();
  for (const asset of assets) {
    const depth = depthByAsset.get(asset.id) ?? 0;
    const bucket = byDepth.get(depth) ?? [];
    bucket.push(asset.id);
    byDepth.set(depth, bucket);
  }

  const nodes: TopologyNode[] = assets.map((asset) => {
    const depth = depthByAsset.get(asset.id) ?? 0;
    const indexInLayer = (byDepth.get(depth) ?? []).indexOf(asset.id);
    return {
      id: asset.id,
      position: { x: depth * 300, y: indexInLayer * 140 },
      data: {
        label: asset.displayName ?? asset.hostname,
        hostname: asset.hostname,
        category: asset.assetType.category,
        status: asset.status,
        assetType: asset.assetType.name,
        depth,
      },
    };
  });

  const nodeIds = new Set(nodes.map((node) => node.id));
  const edges: TopologyEdge[] = relationships
    .filter((relationship) => nodeIds.has(relationship.sourceAssetId) && nodeIds.has(relationship.targetAssetId))
    .map((relationship) => ({
      id: relationship.id,
      source: relationship.sourceAssetId,
      target: relationship.targetAssetId,
      label: relationship.type,
      data: { type: relationship.type, verified: relationship.verified, confidence: relationship.confidence },
    }));

  return { nodes, edges, truncated };
}

async function collectNeighbourhood(rootAssetId: string, depth: number) {
  const collected = new Map<string, { sourceAssetId: string; targetAssetId: string; id: string; type: string; verified: boolean; confidence: number | null }>();
  let frontier = [rootAssetId];
  const visited = new Set(frontier);

  for (let level = 0; level < depth && frontier.length > 0; level += 1) {
    const rows = await prisma.assetRelationship.findMany({
      where: {
        OR: [{ sourceAssetId: { in: frontier } }, { targetAssetId: { in: frontier } }],
        AND: [{ sourceAsset: { deletedAt: null } }, { targetAsset: { deletedAt: null } }],
      },
      select: {
        id: true,
        sourceAssetId: true,
        targetAssetId: true,
        type: true,
        verified: true,
        confidence: true,
      },
    });

    const next: string[] = [];
    for (const row of rows) {
      collected.set(row.id, row);
      for (const id of [row.sourceAssetId, row.targetAssetId]) {
        if (!visited.has(id)) {
          visited.add(id);
          next.push(id);
        }
      }
    }
    frontier = next;
  }

  return [...collected.values()];
}

export interface ImpactResult {
  asset: { id: string; hostname: string; displayName: string | null };
  direction: "upstream" | "downstream" | "both";
  depth: number;
  assets: Array<{ id: string; hostname: string; displayName: string | null; status: string; assetType: string; depth: number }>;
  applications: Array<{ id: string; name: string; code: string; criticality: string; status: string; viaAsset: string }>;
  relationships: Array<{ id: string; source: string; target: string; type: string; verified: boolean }>;
}

/**
 * Impact analysis: walks relationships to identify the infrastructure and
 * business applications affected by (or depended on by) an asset.
 */
export async function getImpact(assetId: string, direction: "upstream" | "downstream" | "both", maxDepth: number): Promise<ImpactResult> {
  const root = await prisma.asset.findFirst({
    where: { id: assetId, deletedAt: null },
    select: { id: true, hostname: true, displayName: true },
  });
  if (!root) throw new NotFoundError("Asset");

  const visited = new Map<string, number>([[assetId, 0]]);
  const relationships: ImpactResult["relationships"] = [];
  let frontier = [assetId];

  const followsDownstream = direction === "downstream" || direction === "both";
  const followsUpstream = direction === "upstream" || direction === "both";

  for (let level = 0; level < maxDepth && frontier.length > 0; level += 1) {
    const rows = await prisma.assetRelationship.findMany({
      where: {
        OR: [
          ...(followsDownstream ? [{ sourceAssetId: { in: frontier } }] : []),
          ...(followsUpstream ? [{ targetAssetId: { in: frontier } }] : []),
        ],
        AND: [{ sourceAsset: { deletedAt: null } }, { targetAsset: { deletedAt: null } }],
      },
      select: { id: true, sourceAssetId: true, targetAssetId: true, type: true, verified: true },
    });

    const next: string[] = [];
    for (const row of rows) {
      const candidate = followsDownstream && frontier.includes(row.sourceAssetId) ? row.targetAssetId : row.sourceAssetId;
      if (!visited.has(candidate)) {
        visited.set(candidate, level + 1);
        next.push(candidate);
      }
      if (!relationships.some((existing) => existing.id === row.id)) {
        relationships.push({
          id: row.id,
          source: row.sourceAssetId,
          target: row.targetAssetId,
          type: row.type,
          verified: row.verified,
        });
      }
    }
    frontier = next;
  }

  const assetIds = [...visited.keys()].filter((id) => id !== assetId);
  const assets = await prisma.asset.findMany({
    where: { id: { in: assetIds }, deletedAt: null },
    select: {
      id: true,
      hostname: true,
      displayName: true,
      status: true,
      assetType: { select: { category: true } },
    },
  });

  const applicationLinks = await prisma.applicationServer.findMany({
    where: { assetId: { in: assetIds }, application: { deletedAt: null } },
    select: {
      assetId: true,
      application: { select: { id: true, name: true, code: true, criticality: true, status: true } },
    },
  });

  const seen = new Set<string>();
  const applications = applicationLinks
    .filter((link) => {
      const key = `${link.application.id}:${link.assetId}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .map((link) => ({
      ...link.application,
      criticality: String(link.application.criticality),
      status: String(link.application.status),
      viaAsset: link.assetId,
    }));

  return {
    asset: root,
    direction,
    depth: maxDepth,
    assets: assets.map((asset) => ({
      id: asset.id,
      hostname: asset.hostname,
      displayName: asset.displayName,
      status: asset.status,
      assetType: asset.assetType.category,
      depth: visited.get(asset.id) ?? 1,
    })),
    applications,
    relationships,
  };
}
