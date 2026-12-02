import fs from "node:fs";
import ExcelJS from "exceljs";
import { Prisma } from "@prisma/client";
import type { Request } from "express";
import { prisma } from "../../lib/prisma";
import { BadRequestError, NotFoundError, UnprocessableError } from "../../lib/errors";
import { recordAudit, type AuditActor } from "../../lib/audit";
import { createAssetForModule, hostnameFromName } from "../../lib/asset-link";
import { parseSubnet } from "../../lib/ip";

export type ImportEntity = "server" | "storage" | "network" | "application" | "ip";

export interface ParsedRow {
  rowNumber: number;
  values: Record<string, string>;
}

export interface RowError {
  rowNumber: number;
  field?: string;
  message: string;
  rawData?: Record<string, string>;
}

export const TEMPLATES: Record<ImportEntity, { headers: string[]; example: string[] }> = {
  server: {
    headers: [
      "hostname",
      "asset_tag",
      "display_name",
      "asset_type",
      "manufacturer",
      "model",
      "serial_number",
      "primary_ip",
      "management_ip",
      "operating_system",
      "os_version",
      "cpu_cores",
      "memory_gb",
      "disk_gb",
      "environment",
      "location_code",
      "owner_name",
      "owner_email",
      "status",
      "description",
    ],
    example: [
      "srv-app-01.example.com",
      "AST-0001",
      "App Server 01",
      "Physical Server",
      "Dell",
      "PowerEdge R660",
      "SN123456",
      "10.0.0.10",
      "10.0.0.10",
      "Ubuntu",
      "24.04 LTS",
      "32",
      "64",
      "1920",
      "Production",
      "DC1",
      "Platform Engineering",
      "platform@example.com",
      "active",
      "Primary application server",
    ],
  },
  storage: {
    headers: [
      "name",
      "vendor",
      "model",
      "serial_number",
      "management_ip",
      "adapter",
      "total_gb",
      "used_gb",
      "health_status",
      "environment",
      "location_code",
      "firmware_version",
    ],
    example: ["PowerStore 5000T", "Dell", "PowerStore 5000T", "STG-0001", "10.0.0.20", "powerstore", "51200", "32768", "healthy", "Production", "DC1", "4.0.1.0"],
  },
  network: {
    headers: ["hostname", "management_ip", "vendor", "model", "serial_number", "firmware", "device_role", "location_code", "environment"],
    example: ["sw-core-01.example.com", "10.0.0.2", "Cisco", "Nexus 93180YC-FX", "NET-0001", "10.4(3)", "switch", "DC1", "Production"],
  },
  application: {
    headers: [
      "name",
      "code",
      "description",
      "category",
      "criticality",
      "status",
      "business_owner",
      "technical_owner",
      "owner_email",
      "production_url",
      "environment",
    ],
    example: ["Payroll", "PAYROLL", "Payroll processing", "Business", "critical", "active", "Finance Director", "Payroll Team", "payroll@example.com", "https://payroll.example.com", "Production"],
  },
  ip: {
    headers: ["address", "subnet", "gateway", "vlan", "hostname", "assignment_status", "environment"],
    example: ["10.0.0.50", "10.0.0.0/24", "10.0.0.1", "10", "srv-app-01.example.com", "assigned", "Production"],
  },
};

async function readSpreadsheet(filePath: string): Promise<{ headers: string[]; rows: ParsedRow[] }> {
  const workbook = new ExcelJS.Workbook();
  const extension = filePath.toLowerCase().split(".").pop();

  if (extension === "csv") {
    await workbook.csv.readFile(filePath);
  } else if (extension === "xlsx" || extension === "xls") {
    await workbook.xlsx.readFile(filePath);
  } else {
    throw new BadRequestError("Only CSV and XLSX files are supported");
  }

  const worksheet = workbook.worksheets[0];
  if (!worksheet) throw new BadRequestError("The uploaded file contains no worksheets");

  const headerRow = worksheet.getRow(1);
  const headers: string[] = [];
  headerRow.eachCell({ includeEmpty: false }, (cell, columnNumber) => {
    headers[columnNumber] = String(cell.value ?? "").trim();
  });

  if (headers.filter(Boolean).length === 0) throw new BadRequestError("The file has no header row");

  const rows: ParsedRow[] = [];
  worksheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
    if (rowNumber === 1) return;
    const values: Record<string, string> = {};
    let hasValue = false;
    headers.forEach((header, columnNumber) => {
      if (!header) return;
      const cell = row.getCell(columnNumber);
      const text = cell.text?.trim() ?? "";
      if (text !== "") hasValue = true;
      values[header] = text;
    });
    if (hasValue) rows.push({ rowNumber, values });
  });

  return { headers: headers.filter(Boolean), rows };
}

function normalizeHeader(header: string): string {
  return header.toLowerCase().trim().replace(/[\s-]+/g, "_");
}

function normalizeRow(values: Record<string, string>): Record<string, string> {
  const normalized: Record<string, string> = {};
  for (const [key, value] of Object.entries(values)) {
    normalized[normalizeHeader(key)] = value;
  }
  return normalized;
}

interface ValidatedRow {
  rowNumber: number;
  data: Record<string, unknown>;
  existingId?: string;
  duplicate?: boolean;
  errors: Array<{ field?: string; message: string }>;
}

function toInt(value: string | undefined): number | undefined {
  if (value === undefined || value.trim() === "") return undefined;
  const parsed = Number(value.replace(/,/g, ""));
  if (!Number.isFinite(parsed) || !Number.isInteger(parsed)) throw new Error(`"${value}" is not a whole number`);
  return parsed;
}

function toGb(value: string | undefined): number | undefined {
  const gb = toInt(value);
  if (gb === undefined) return undefined;
  if (gb < 0) throw new Error("Capacity cannot be negative");
  return gb * 1024 ** 3;
}

function toNumber(value: string | undefined): number | undefined {
  if (value === undefined || value.trim() === "") return undefined;
  const parsed = Number(value.replace(/,/g, ""));
  if (!Number.isFinite(parsed)) throw new Error(`"${value}" is not a number`);
  return parsed;
}

async function resolveEnvironmentId(name?: string): Promise<string | null> {
  if (!name) return null;
  const environment = await prisma.environment.findFirst({
    where: { OR: [{ name: { equals: name, mode: "insensitive" } }, { slug: { equals: name.toLowerCase(), mode: "insensitive" } }] },
    select: { id: true },
  });
  return environment?.id ?? null;
}

async function resolveLocationId(code?: string): Promise<string | null> {
  if (!code) return null;
  const location = await prisma.location.findFirst({
    where: { OR: [{ code: { equals: code, mode: "insensitive" } }, { name: { equals: code, mode: "insensitive" } }] },
    select: { id: true },
  });
  return location?.id ?? null;
}

async function resolveAssetTypeId(name?: string): Promise<string | null> {
  if (!name) return null;
  const type = await prisma.assetType.findFirst({
    where: { OR: [{ name: { equals: name, mode: "insensitive" } }, { slug: name.toLowerCase() }] },
    select: { id: true },
  });
  return type?.id ?? null;
}

async function resolveOperatingSystemId(name?: string, version?: string): Promise<string | null> {
  if (!name) return null;
  const systems = await prisma.operatingSystem.findMany({ select: { id: true, name: true, version: true } });
  const targetName = name.toLowerCase().trim();
  const targetVersion = version?.toLowerCase().trim();

  // Prefer an exact name+version match, then an exact version prefix, then name only.
  const exact = systems.find(
    (os) => os.name.toLowerCase() === targetName && (!targetVersion || os.version.toLowerCase() === targetVersion),
  );
  if (exact) return exact.id;
  const prefix = systems.find(
    (os) => os.name.toLowerCase() === targetName && targetVersion && os.version.toLowerCase().startsWith(targetVersion),
  );
  if (prefix) return prefix.id;
  const byFullLabel = systems.find((os) => `${os.name} ${os.version}`.toLowerCase() === targetName);
  return byFullLabel?.id ?? null;
}

const VALID_STATUSES = ["active", "inactive", "maintenance", "provisioning", "retired", "archived", "unknown"];
const VALID_ROLES = ["switch", "router", "firewall", "load_balancer", "other"];
const VALID_ADAPTERS = ["powerstore", "unity", "powerprotect", "generic_san", "nas", "other"];
const VALID_CRITICALITY = ["low", "medium", "high", "critical"];
const VALID_APP_STATUS = ["active", "inactive", "maintenance", "retired", "decommissioned"];
const VALID_IP_STATUS = ["available", "reserved", "assigned", "dhcp", "unknown"];

async function validateRow(entity: ImportEntity, raw: Record<string, string>, rowNumber: number): Promise<ValidatedRow> {
  const values = normalizeRow(raw);
  const errors: ValidatedRow["errors"] = [];
  const data: Record<string, unknown> = {};
  let existingId: string | undefined;

  const required = (field: string, label: string): string | undefined => {
    const value = values[field]?.trim();
    if (!value) {
      errors.push({ field, message: `${label} is required` });
      return undefined;
    }
    return value;
  };

  try {
    if (entity === "server") {
      const hostname = required("hostname", "Hostname");
      if (!hostname) return { rowNumber, data, errors };
      const assetTypeId = (await resolveAssetTypeId(values.asset_type)) ?? (await resolveAssetTypeId("Physical Server"));
      if (!assetTypeId) errors.push({ field: "asset_type", message: "No matching asset type configured" });

      const environmentId = await resolveEnvironmentId(values.environment);
      if (values.environment && !environmentId) errors.push({ field: "environment", message: `Environment "${values.environment}" not found` });
      const locationId = await resolveLocationId(values.location_code);
      if (values.location_code && !locationId) errors.push({ field: "location_code", message: `Location "${values.location_code}" not found` });

      const status = values.status?.toLowerCase();
      if (status && !VALID_STATUSES.includes(status)) errors.push({ field: "status", message: `Unknown status "${status}"` });

      const assetTag = values.asset_tag || null;
      const serialNumber = values.serial_number || null;
      const existing = await prisma.asset.findFirst({
        where: {
          deletedAt: null,
          OR: [
            { hostname: { equals: hostname, mode: "insensitive" }, environmentId },
            ...(assetTag ? [{ assetTag }] : []),
            ...(serialNumber ? [{ serialNumber }] : []),
          ],
        },
        select: { id: true },
      });
      existingId = existing?.id;

      // Prefer the GB column; keep accepting legacy MB files.
      const memoryGb = toNumber(values.memory_gb);
      const memoryMb = memoryGb !== undefined ? Math.round(memoryGb * 1024) : toInt(values.memory_mb);

      Object.assign(data, {
        hostname,
        assetTag,
        displayName: values.display_name || null,
        assetTypeId,
        manufacturer: values.manufacturer || null,
        model: values.model || null,
        serialNumber,
        primaryIp: values.primary_ip || null,
        managementIp: values.management_ip || null,
        operatingSystemId: await resolveOperatingSystemId(values.operating_system, values.os_version),
        osVersion: values.os_version || null,
        cpuCores: toInt(values.cpu_cores),
        memoryMb,
        diskBytes: toGb(values.disk_gb) !== undefined ? BigInt(toGb(values.disk_gb)!) : undefined,
        environmentId,
        locationId,
        ownerName: values.owner_name || null,
        ownerEmail: values.owner_email || null,
        status: (status as never) ?? "active",
        description: values.description || null,
      });
    }

    if (entity === "storage") {
      const name = required("name", "Storage system name");
      const vendor = required("vendor", "Vendor");
      if (!name || !vendor) return { rowNumber, data, errors };
      const adapter = values.adapter?.toLowerCase();
      if (adapter && !VALID_ADAPTERS.includes(adapter)) errors.push({ field: "adapter", message: `Unknown adapter "${adapter}"` });
      const total = toGb(values.total_gb) ?? 0;
      const used = toGb(values.used_gb) ?? 0;
      const existing = await prisma.storageSystem.findFirst({ where: { name, deletedAt: null }, select: { id: true } });
      existingId = existing?.id;
      Object.assign(data, {
        name,
        vendor,
        model: values.model || null,
        serialNumber: values.serial_number || null,
        managementIp: values.management_ip || null,
        firmwareVersion: values.firmware_version || null,
        adapter: (adapter as never) ?? "other",
        totalBytes: BigInt(total),
        usedBytes: BigInt(used),
        freeBytes: BigInt(Math.max(0, total - used)),
        usagePercent: total > 0 ? Math.round((used / total) * 10_000) / 100 : 0,
        healthStatus: (values.health_status?.toLowerCase() as never) ?? "unknown",
        environmentId: await resolveEnvironmentId(values.environment),
        locationId: await resolveLocationId(values.location_code),
      });
    }

    if (entity === "network") {
      const hostname = required("hostname", "Hostname");
      if (!hostname) return { rowNumber, data, errors };
      const role = (values.device_role?.toLowerCase() ?? "switch") as string;
      if (!VALID_ROLES.includes(role)) errors.push({ field: "device_role", message: `Unknown device role "${role}"` });
      const existing = await prisma.networkDevice.findFirst({ where: { hostname, deletedAt: null }, select: { id: true } });
      existingId = existing?.id;
      Object.assign(data, {
        hostname,
        managementIp: values.management_ip || null,
        vendor: values.vendor || null,
        model: values.model || null,
        serialNumber: values.serial_number || null,
        firmware: values.firmware || null,
        deviceRole: role,
        environmentId: await resolveEnvironmentId(values.environment),
        locationId: await resolveLocationId(values.location_code),
      });
    }

    if (entity === "application") {
      const name = required("name", "Application name");
      const code = required("code", "Application code");
      if (!name || !code) return { rowNumber, data, errors };
      const criticality = values.criticality?.toLowerCase() ?? "medium";
      if (!VALID_CRITICALITY.includes(criticality)) errors.push({ field: "criticality", message: `Unknown criticality "${criticality}"` });
      const status = values.status?.toLowerCase() ?? "active";
      if (!VALID_APP_STATUS.includes(status)) errors.push({ field: "status", message: `Unknown status "${status}"` });
      const existing = await prisma.application.findUnique({ where: { code: code.toUpperCase() }, select: { id: true } });
      existingId = existing?.id;
      Object.assign(data, {
        name,
        code: code.toUpperCase(),
        description: values.description || null,
        category: values.category || null,
        criticality,
        status,
        businessOwner: values.business_owner || null,
        technicalOwner: values.technical_owner || null,
        ownerEmail: values.owner_email || null,
        productionUrl: values.production_url || null,
        environmentId: await resolveEnvironmentId(values.environment),
      });
    }

    if (entity === "ip") {
      const address = required("address", "IP address");
      if (!address) return { rowNumber, data, errors };
      let subnetId: string | null = null;
      if (values.subnet) {
        const subnet = await prisma.subnet.findUnique({ where: { cidr: values.subnet.trim() }, select: { id: true, cidr: true } });
        if (!subnet) {
          errors.push({ field: "subnet", message: `Subnet "${values.subnet}" not found` });
        } else {
          subnetId = subnet.id;
          if (!parseSubnet(subnet.cidr).contains(address)) {
            errors.push({ field: "address", message: `${address} is not inside ${subnet.cidr}` });
          }
        }
      }
      const assignmentStatus = values.assignment_status?.toLowerCase() ?? "available";
      if (!VALID_IP_STATUS.includes(assignmentStatus)) errors.push({ field: "assignment_status", message: `Unknown status "${assignmentStatus}"` });
      const existing = await prisma.iPAddress.findFirst({ where: { address, subnetId }, select: { id: true } });
      existingId = existing?.id;
      Object.assign(data, {
        address,
        subnetId,
        gateway: values.gateway || null,
        hostname: values.hostname || null,
        assignmentStatus,
        environmentId: await resolveEnvironmentId(values.environment),
      });
    }
  } catch (error) {
    errors.push({ message: error instanceof Error ? error.message : "Invalid value" });
  }

  return { rowNumber, data, existingId, duplicate: Boolean(existingId), errors };
}

async function validateRows(entity: ImportEntity, rows: ParsedRow[]): Promise<ValidatedRow[]> {
  const validated: ValidatedRow[] = [];
  for (const row of rows.slice(0, 5000)) {
    validated.push(await validateRow(entity, row.values, row.rowNumber));
  }
  return validated;
}

export async function createPreview(input: {
  entity: ImportEntity;
  file: Express.Multer.File;
  actor: AuditActor;
  req: Request;
}) {
  const { headers, rows } = await readSpreadsheet(input.file.path);
  if (rows.length === 0) throw new BadRequestError("The file contains no data rows");
  if (rows.length > 5000) throw new BadRequestError("Imports are limited to 5,000 rows per file");

  const validated = await validateRows(input.entity, rows);
  const errors: RowError[] = validated.flatMap((row) =>
    row.errors.map((error) => ({ rowNumber: row.rowNumber, field: error.field, message: error.message, rawData: rows.find((item) => item.rowNumber === row.rowNumber)?.values })),
  );

  const job = await prisma.importJob.create({
    data: {
      type: input.entity as never,
      filename: input.file.originalname.slice(0, 255),
      status: "validated",
      totalRows: rows.length,
      errorRows: validated.filter((row) => row.errors.length > 0).length,
      createdById: input.actor.id,
      sourcePath: input.file.path,
      mapping: Object.fromEntries(headers.map((header) => [normalizeHeader(header), normalizeHeader(header)])),
      errorReport: {
        headers,
        previewRows: validated.slice(0, 25).map((row) => ({
          rowNumber: row.rowNumber,
          data: row.data,
          duplicate: row.duplicate,
        })),
        errors: errors.slice(0, 500),
      } as never,
      startedAt: new Date(),
    },
  });

  await recordAudit({
    action: "import.previewed",
    entityType: "importJob",
    entityId: job.id,
    changes: { type: input.entity, rows: rows.length, errors: errors.length },
    actor: input.actor,
    req: input.req,
  });

  return {
    importJobId: job.id,
    entity: input.entity,
    headers,
    detectedMapping: Object.fromEntries(headers.map((header) => [normalizeHeader(header), normalizeHeader(header)])),
    totalRows: rows.length,
    validRows: validated.filter((row) => row.errors.length === 0).length,
    duplicateRows: validated.filter((row) => row.duplicate).length,
    errorRows: validated.filter((row) => row.errors.length > 0).length,
    preview: validated.slice(0, 25).map((row) => ({ rowNumber: row.rowNumber, data: row.data, duplicate: row.duplicate, errors: row.errors })),
    errors: errors.slice(0, 100),
  };
}

async function applyRow(entity: ImportEntity, row: ValidatedRow, actorId: string, tx: Prisma.TransactionClient): Promise<"created" | "updated"> {
  if (entity === "server") {
    const data = row.data as Record<string, unknown>;
    if (row.existingId) {
      await tx.asset.update({ where: { id: row.existingId }, data: { ...data, updatedById: actorId } as never });
      return "updated";
    }
    await tx.asset.create({
      data: { ...data, createdById: actorId, updatedById: actorId, source: "import" } as never,
    });
    return "created";
  }

  if (entity === "storage") {
    const data = row.data as Record<string, unknown>;
    if (row.existingId) {
      await tx.storageSystem.update({ where: { id: row.existingId }, data: data as never });
      return "updated";
    }
    const assetId = await createAssetForModule({
      assetTypeSlug: "storage_system",
      hostname: hostnameFromName(String(data.name), "storage"),
      displayName: String(data.name),
      manufacturer: data.vendor as string,
      model: (data.model as string) ?? null,
      serialNumber: (data.serialNumber as string) ?? null,
      managementIp: (data.managementIp as string) ?? null,
      environmentId: (data.environmentId as string) ?? null,
      locationId: (data.locationId as string) ?? null,
    }, tx);
    await tx.storageSystem.create({ data: { ...data, assetId } as never });
    return "created";
  }

  if (entity === "network") {
    const data = row.data as Record<string, unknown>;
    if (row.existingId) {
      await tx.networkDevice.update({ where: { id: row.existingId }, data: data as never });
      return "updated";
    }
    const role = String(data.deviceRole ?? "switch");
    const typeSlug =
      role === "router" ? "router" : role === "firewall" ? "firewall" : role === "load_balancer" ? "load_balancer" : role === "switch" ? "network_switch" : "other";
    const assetId = await createAssetForModule({
      assetTypeSlug: typeSlug,
      hostname: String(data.hostname),
      displayName: String(data.hostname),
      manufacturer: (data.vendor as string) ?? null,
      model: (data.model as string) ?? null,
      serialNumber: (data.serialNumber as string) ?? null,
      managementIp: (data.managementIp as string) ?? null,
      environmentId: (data.environmentId as string) ?? null,
      locationId: (data.locationId as string) ?? null,
    }, tx);
    await tx.networkDevice.create({ data: { ...data, assetId } as never });
    return "created";
  }

  if (entity === "application") {
    const data = row.data as Record<string, unknown>;
    if (row.existingId) {
      await tx.application.update({ where: { id: row.existingId }, data: data as never });
      return "updated";
    }
    await tx.application.create({ data: data as never });
    return "created";
  }

  const data = row.data as Record<string, unknown>;
  if (row.existingId) {
    await tx.iPAddress.update({ where: { id: row.existingId }, data: data as never });
    return "updated";
  }
  await tx.iPAddress.create({ data: data as never });
  return "created";
}

export async function commitImport(
  jobId: string,
  options: { mode: "upsert" | "skip"; actor: AuditActor; req: Request },
) {
  const job = await prisma.importJob.findUnique({ where: { id: jobId } });
  if (!job) throw new NotFoundError("Import job");
  if (job.status === "completed") throw new BadRequestError("This import has already been committed");
  if (!job.sourcePath || !fileExists(job.sourcePath)) {
    throw new BadRequestError("The uploaded file is no longer available. Upload it again.");
  }

  const { rows } = await readSpreadsheet(job.sourcePath);
  const validated = await validateRows(job.type as ImportEntity, rows);
  const invalid = validated.filter((row) => row.errors.length > 0);
  if (invalid.length > 0) {
    throw new UnprocessableError(`${invalid.length} row(s) failed validation. Correct them and upload the file again.`, {
      errors: invalid.slice(0, 50).map((row) => ({ rowNumber: row.rowNumber, errors: row.errors })),
    });
  }

  const toApply = options.mode === "skip" ? validated.filter((row) => !row.duplicate) : validated;
  const skipped = validated.length - toApply.length;

  let created = 0;
  let updated = 0;

  try {
    await prisma.$transaction(
      async (tx) => {
        for (const row of toApply) {
          const result = await applyRow(job.type as ImportEntity, row, options.actor.id, tx);
          if (result === "created") created += 1;
          else updated += 1;
        }
        await tx.importJob.update({
          where: { id: jobId },
          data: {
            status: "completed",
            createdRows: created,
            updatedRows: updated,
            skippedRows: skipped,
            errorRows: 0,
            finishedAt: new Date(),
          },
        });
      },
      { timeout: 120_000, maxWait: 10_000 },
    );
  } catch (error) {
    await prisma.importJob.update({
      where: { id: jobId },
      data: {
        status: "failed",
        errorRows: validated.length,
        finishedAt: new Date(),
        errorReport: { message: error instanceof Error ? error.message : "Import failed" } as never,
      },
    });
    throw error;
  }

  await recordAudit({
    action: "import.committed",
    entityType: "importJob",
    entityId: jobId,
    changes: { type: job.type, created, updated, skipped, mode: options.mode },
    actor: options.actor,
    req: options.req,
  });

  return { importJobId: jobId, created, updated, skipped, total: validated.length };
}

function fileExists(path: string): boolean {
  try {
    return fs.existsSync(path);
  } catch {
    return false;
  }
}

export async function listImportJobs(page: number, pageSize: number) {
  const [total, items] = await prisma.$transaction([
    prisma.importJob.count(),
    prisma.importJob.findMany({
      include: { createdBy: { select: { id: true, email: true } }, _count: { select: { rowErrors: true } } },
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);
  return { items, total };
}

export async function getImportJob(id: string) {
  const job = await prisma.importJob.findUnique({
    where: { id },
    include: { createdBy: { select: { id: true, email: true } }, rowErrors: { orderBy: { rowNumber: "asc" }, take: 500 } },
  });
  if (!job) throw new NotFoundError("Import job");
  return job;
}

export function templateCsv(entity: ImportEntity): string {
  const template = TEMPLATES[entity];
  const escape = (value: string) => (/[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value);
  return `\uFEFF${template.headers.map(escape).join(",")}\r\n${template.example.map(escape).join(",")}\r\n`;
}

