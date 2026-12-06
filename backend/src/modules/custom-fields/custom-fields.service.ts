import { Prisma, type CustomFieldDefinition, type CustomFieldValue } from "@prisma/client";
import type { Request } from "express";
import { prisma } from "../../lib/prisma";
import { BadRequestError, NotFoundError } from "../../lib/errors";
import { recordAudit, type AuditActor } from "../../lib/audit";
import type { CustomFieldDefinitionInput, CustomFieldDefinitionUpdate } from "@infravault/shared";

export interface CustomFieldEntry {
  definitionId: string;
  key: string;
  label: string;
  description: string | null;
  fieldType: string;
  options: string[];
  isRequired: boolean;
  showInList: boolean;
  sortOrder: number;
  value: string | number | boolean | string[] | null;
}

function optionsOf(definition: CustomFieldDefinition): string[] {
  if (!Array.isArray(definition.options)) return [];
  return definition.options.filter((option): option is string => typeof option === "string");
}

function serializeValue(row: CustomFieldValue | undefined): string | number | boolean | string[] | null {
  if (!row) return null;
  if (row.valueArray.length > 0) return row.valueArray;
  if (row.valueBoolean !== null) return row.valueBoolean;
  if (row.valueNumber !== null) return row.valueNumber;
  if (row.valueDate !== null) return row.valueDate.toISOString().slice(0, 10);
  return row.valueText;
}

export function mapCustomField(definition: CustomFieldDefinition, row?: CustomFieldValue): CustomFieldEntry {
  return {
    definitionId: definition.id,
    key: definition.key,
    label: definition.label,
    description: definition.description,
    fieldType: definition.fieldType,
    options: optionsOf(definition),
    isRequired: definition.isRequired,
    showInList: definition.showInList,
    sortOrder: definition.sortOrder,
    value: serializeValue(row),
  };
}

function applicableWhere(assetTypeId: string): Prisma.CustomFieldDefinitionWhereInput {
  return { OR: [{ assetTypeId: null }, { assetTypeId }] };
}

export async function listDefinitions(query: { assetTypeId?: string; includeInactive?: boolean }) {
  const where: Prisma.CustomFieldDefinitionWhereInput = {
    ...(query.includeInactive ? {} : { isActive: true }),
    ...(query.assetTypeId ? applicableWhere(query.assetTypeId) : {}),
  };
  return prisma.customFieldDefinition.findMany({
    where,
    orderBy: [{ sortOrder: "asc" }, { label: "asc" }],
    include: { assetType: { select: { id: true, name: true, category: true } }, _count: { select: { values: true } } },
  });
}

export async function findDefinition(id: string) {
  const definition = await prisma.customFieldDefinition.findUnique({ where: { id } });
  if (!definition) throw new NotFoundError("Custom field");
  return definition;
}

export async function createDefinition(
  input: CustomFieldDefinitionInput,
  actor: AuditActor,
  req: Request,
): Promise<CustomFieldDefinition> {
  const duplicate = await prisma.customFieldDefinition.findUnique({ where: { key: input.key } });
  if (duplicate) throw new BadRequestError("A custom field with this key already exists");

  const definition = await prisma.customFieldDefinition.create({
    data: {
      key: input.key,
      label: input.label,
      description: input.description ?? null,
      fieldType: input.fieldType,
      assetTypeId: input.assetTypeId ?? null,
      options: input.options ?? undefined,
      isRequired: input.isRequired ?? false,
      isSearchable: input.isSearchable ?? true,
      showInList: input.showInList ?? false,
      sortOrder: input.sortOrder ?? 0,
      isActive: input.isActive ?? true,
    },
  });
  await recordAudit({
    action: "custom_field.created",
    entityType: "customField",
    entityId: definition.id,
    changes: { key: definition.key, fieldType: definition.fieldType, assetTypeId: definition.assetTypeId },
    actor,
    req,
  });
  return definition;
}

export async function updateDefinition(
  id: string,
  input: CustomFieldDefinitionUpdate,
  actor: AuditActor,
  req: Request,
): Promise<CustomFieldDefinition> {
  const existing = await findDefinition(id);

  if (input.key && input.key !== existing.key) {
    const duplicate = await prisma.customFieldDefinition.findUnique({ where: { key: input.key } });
    if (duplicate) throw new BadRequestError("A custom field with this key already exists");
  }

  const typeChanged = input.fieldType !== undefined && input.fieldType !== existing.fieldType;
  const scopeChanged = input.assetTypeId !== undefined && (input.assetTypeId ?? null) !== existing.assetTypeId;
  if (typeChanged || scopeChanged) {
    const inUse = await prisma.customFieldValue.count({ where: { definitionId: id } });
    if (inUse > 0) {
      throw new BadRequestError("Field type and asset type scope cannot change while values exist");
    }
  }

  const definition = await prisma.customFieldDefinition.update({
    where: { id },
    data: {
      ...(input.key !== undefined ? { key: input.key } : {}),
      ...(input.label !== undefined ? { label: input.label } : {}),
      ...(input.description !== undefined ? { description: input.description } : {}),
      ...(input.fieldType !== undefined ? { fieldType: input.fieldType } : {}),
      ...(input.assetTypeId !== undefined ? { assetTypeId: input.assetTypeId } : {}),
      ...(input.options !== undefined
        ? { options: input.options === null ? Prisma.DbNull : input.options }
        : {}),
      ...(input.isRequired !== undefined ? { isRequired: input.isRequired } : {}),
      ...(input.isSearchable !== undefined ? { isSearchable: input.isSearchable } : {}),
      ...(input.showInList !== undefined ? { showInList: input.showInList } : {}),
      ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
      ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
    },
  });
  await recordAudit({
    action: "custom_field.updated",
    entityType: "customField",
    entityId: id,
    changes: { key: definition.key, changes: input },
    actor,
    req,
  });
  return definition;
}

export async function deleteDefinition(id: string, actor: AuditActor, req: Request): Promise<void> {
  const existing = await findDefinition(id);
  const values = await prisma.customFieldValue.count({ where: { definitionId: id } });
  await prisma.customFieldDefinition.delete({ where: { id } });
  await recordAudit({
    action: "custom_field.deleted",
    entityType: "customField",
    entityId: id,
    changes: { key: existing.key, valuesRemoved: values },
    actor,
    req,
  });
}

export async function getAssetCustomFields(assetId: string): Promise<CustomFieldEntry[]> {
  const asset = await prisma.asset.findFirst({
    where: { id: assetId, deletedAt: null },
    select: { id: true, assetTypeId: true },
  });
  if (!asset) throw new NotFoundError("Asset");

  const [definitions, values] = await Promise.all([
    prisma.customFieldDefinition.findMany({
      where: { isActive: true, ...applicableWhere(asset.assetTypeId) },
      orderBy: [{ sortOrder: "asc" }, { label: "asc" }],
    }),
    prisma.customFieldValue.findMany({ where: { assetId } }),
  ]);
  const byDefinition = new Map(values.map((value) => [value.definitionId, value]));
  return definitions.map((definition) => mapCustomField(definition, byDefinition.get(definition.id)));
}

export async function customFieldsForAssets(
  assetIds: string[],
  options: { onlyShowInList?: boolean } = {},
): Promise<Map<string, CustomFieldEntry[]>> {
  const result = new Map<string, CustomFieldEntry[]>();
  if (assetIds.length === 0) return result;

  const definitions = await prisma.customFieldDefinition.findMany({
    where: { isActive: true, ...(options.onlyShowInList ? { showInList: true } : {}) },
    orderBy: [{ sortOrder: "asc" }, { label: "asc" }],
  });
  if (definitions.length === 0) return result;

  const values = await prisma.customFieldValue.findMany({
    where: { assetId: { in: assetIds }, definitionId: { in: definitions.map((definition) => definition.id) } },
  });
  const definitionById = new Map(definitions.map((definition) => [definition.id, definition]));
  const valueByAsset = new Map<string, Map<string, CustomFieldValue>>();
  for (const value of values) {
    const assetValues = valueByAsset.get(value.assetId) ?? new Map<string, CustomFieldValue>();
    assetValues.set(value.definitionId, value);
    valueByAsset.set(value.assetId, assetValues);
  }

  for (const assetId of assetIds) {
    const assetValues = valueByAsset.get(assetId) ?? new Map<string, CustomFieldValue>();
    result.set(
      assetId,
      definitions
        .filter((definition) => !definition.assetTypeId || assetValues.has(definition.id))
        .map((definition) => mapCustomField(definitionById.get(definition.id)!, assetValues.get(definition.id))),
    );
  }
  return result;
}

interface NormalizedValue {
  valueText: string | null;
  valueNumber: number | null;
  valueDate: Date | null;
  valueBoolean: boolean | null;
  valueArray: string[];
}

const EMPTY_VALUE: NormalizedValue = {
  valueText: null,
  valueNumber: null,
  valueDate: null,
  valueBoolean: null,
  valueArray: [],
};

function isEmpty(value: unknown): boolean {
  return value === null || value === undefined || value === "" || (Array.isArray(value) && value.length === 0);
}

function normalizeValue(definition: CustomFieldDefinition, raw: unknown): NormalizedValue {
  if (isEmpty(raw)) return EMPTY_VALUE;
  const options = optionsOf(definition);

  switch (definition.fieldType) {
    case "text":
    case "textarea": {
      if (typeof raw !== "string") throw new BadRequestError(`${definition.label} must be text`);
      const value = definition.fieldType === "text" ? raw.trim() : raw.trim();
      if (value.length > 2000) throw new BadRequestError(`${definition.label} is limited to 2000 characters`);
      return { ...EMPTY_VALUE, valueText: value };
    }
    case "number": {
      const value = typeof raw === "number" ? raw : typeof raw === "string" && raw.trim() !== "" ? Number(raw) : NaN;
      if (!Number.isFinite(value) || Math.abs(value) > 1e15) {
        throw new BadRequestError(`${definition.label} must be a number`);
      }
      return { ...EMPTY_VALUE, valueNumber: value };
    }
    case "date": {
      if (typeof raw !== "string") throw new BadRequestError(`${definition.label} must be a date`);
      const value = new Date(raw);
      if (Number.isNaN(value.getTime())) throw new BadRequestError(`${definition.label} must be a valid date`);
      return { ...EMPTY_VALUE, valueDate: value };
    }
    case "boolean": {
      if (typeof raw !== "boolean") throw new BadRequestError(`${definition.label} must be true or false`);
      return { ...EMPTY_VALUE, valueBoolean: raw };
    }
    case "select": {
      if (typeof raw !== "string" || !options.includes(raw)) {
        throw new BadRequestError(`${definition.label} must be one of: ${options.join(", ")}`);
      }
      return { ...EMPTY_VALUE, valueText: raw };
    }
    case "multi_select": {
      if (!Array.isArray(raw) || !raw.every((item): item is string => typeof item === "string")) {
        throw new BadRequestError(`${definition.label} must be a list of values`);
      }
      const unique = [...new Set(raw)];
      if (!unique.every((item) => options.includes(item))) {
        throw new BadRequestError(`${definition.label} contains an unknown option`);
      }
      return { ...EMPTY_VALUE, valueArray: unique };
    }
    case "url": {
      if (typeof raw !== "string") throw new BadRequestError(`${definition.label} must be a URL`);
      let url: URL;
      try {
        url = new URL(raw);
      } catch {
        throw new BadRequestError(`${definition.label} must be a valid URL`);
      }
      if (url.protocol !== "http:" && url.protocol !== "https:") {
        throw new BadRequestError(`${definition.label} must use http or https`);
      }
      return { ...EMPTY_VALUE, valueText: url.toString() };
    }
    case "email": {
      if (typeof raw !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw.trim())) {
        throw new BadRequestError(`${definition.label} must be a valid email address`);
      }
      return { ...EMPTY_VALUE, valueText: raw.trim() };
    }
  }
}

export async function setAssetCustomFields(
  assetId: string,
  values: Record<string, unknown>,
  actor: AuditActor,
  req: Request,
): Promise<CustomFieldEntry[]> {
  const asset = await prisma.asset.findFirst({
    where: { id: assetId, deletedAt: null },
    select: { id: true, assetTypeId: true },
  });
  if (!asset) throw new NotFoundError("Asset");

  const definitions = await prisma.customFieldDefinition.findMany({
    where: { isActive: true, ...applicableWhere(asset.assetTypeId) },
  });
  const definitionById = new Map(definitions.map((definition) => [definition.id, definition]));

  for (const definitionId of Object.keys(values)) {
    if (!definitionById.has(definitionId)) {
      throw new BadRequestError("One or more custom fields do not apply to this asset");
    }
  }

  const normalized = new Map<string, NormalizedValue>();
  for (const definition of definitions) {
    const value = normalizeValue(definition, values[definition.id]);
    if (definition.isRequired && isEmpty(value.valueText) && value.valueNumber === null && value.valueDate === null && value.valueBoolean === null && value.valueArray.length === 0) {
      throw new BadRequestError(`${definition.label} is required`);
    }
    normalized.set(definition.id, value);
  }

  await prisma.$transaction(async (tx) => {
    await tx.customFieldValue.deleteMany({ where: { assetId } });
    const rows = definitions
      .map((definition) => ({ definition, value: normalized.get(definition.id)! }))
      .filter(
        ({ value }) =>
          value.valueText !== null ||
          value.valueNumber !== null ||
          value.valueDate !== null ||
          value.valueBoolean !== null ||
          value.valueArray.length > 0,
      )
      .map(({ definition, value }) => ({
        definitionId: definition.id,
        assetId,
        ...value,
      }));
    if (rows.length > 0) await tx.customFieldValue.createMany({ data: rows });
    await recordAudit({
      action: "asset.custom_fields_updated",
      entityType: "asset",
      entityId: assetId,
      changes: { fields: [...normalized.keys()] },
      actor,
      req,
      tx,
    });
  });

  return getAssetCustomFields(assetId);
}
