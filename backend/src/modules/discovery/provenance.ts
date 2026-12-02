import type { AssetSource } from "@prisma/client";
import { prisma, type Tx } from "../../lib/prisma";

export type ProvenanceEntityType =
  | "asset"
  | "virtual_machine"
  | "hypervisor"
  | "datastore"
  | "storage_system"
  | "storage_pool"
  | "storage_volume"
  | "network_device"
  | "network_interface"
  | "ip_address";

/**
 * Marks fields as manually maintained. Discovery will not overwrite a field
 * whose latest provenance is manual unless the administrator enables
 * `discovery.allowOverwriteManualFields`.
 */
export async function markManualFields(
  entityType: ProvenanceEntityType,
  entityId: string,
  fields: string[],
  db: Tx | typeof prisma = prisma,
): Promise<void> {
  const unique = [...new Set(fields.filter(Boolean))];
  if (unique.length === 0) return;

  await Promise.all(
    unique.map((fieldName) =>
      db.fieldProvenance.upsert({
        where: { entityType_entityId_fieldName: { entityType, entityId, fieldName } },
        create: { entityType, entityId, fieldName, source: "manual" },
        update: { source: "manual" },
      }),
    ),
  );
}

export async function getProvenance(
  entityType: ProvenanceEntityType,
  entityId: string,
  db: Tx | typeof prisma = prisma,
): Promise<Map<string, AssetSource>> {
  const rows = await db.fieldProvenance.findMany({
    where: { entityType, entityId },
    select: { fieldName: true, source: true },
  });
  return new Map(rows.map((row) => [row.fieldName, row.source]));
}

/**
 * A field is protected when provenance says it was manually edited. Legacy
 * manual assets without provenance rows are also protected field-by-field so
 * enabling discovery cannot silently rewrite records that predate provenance
 * tracking. Assets already linked to a discovery integration are treated as
 * discoverable.
 */
export function protectedFields(input: {
  fields: string[];
  provenance: Map<string, AssetSource>;
  legacySource?: AssetSource | null;
  linkedToDiscovery?: boolean;
  allowOverwriteManual: boolean;
}): Set<string> {
  if (input.allowOverwriteManual) return new Set();
  const protectedSet = new Set<string>();
  for (const field of input.fields) {
    const source = input.provenance.get(field);
    if (source === "manual") {
      protectedSet.add(field);
    } else if (!source && input.legacySource === "manual" && !input.linkedToDiscovery) {
      protectedSet.add(field);
    }
  }
  return protectedSet;
}

export async function clearProvenance(
  entityType: ProvenanceEntityType,
  entityId: string,
  db: Tx | typeof prisma = prisma,
): Promise<void> {
  await db.fieldProvenance.deleteMany({ where: { entityType, entityId } });
}
