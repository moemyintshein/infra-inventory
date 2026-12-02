import type { Response } from "express";
import ExcelJS from "exceljs";

/** Maximum number of rows returned by any inventory export. */
export const EXPORT_ROW_LIMIT = 5000;

export interface ExportColumn {
  key: string;
  label: string;
  width?: number;
}

export interface ExportFile {
  buffer: Buffer;
  filename: string;
  contentType: string;
}

function escapeCsv(value: unknown): string {
  if (value === null || value === undefined) return "";
  const text = String(value);
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function exportBaseName(name: string): string {
  const timestamp = new Date().toISOString().slice(0, 10);
  return `infravault-${name}-${timestamp}`;
}

/**
 * Builds a CSV or XLSX export using the shared system-wide conventions:
 * UTF-8 BOM for CSV, frozen header row and bold headers for XLSX, and a
 * timestamped `infravault-<entity>-<date>.<ext>` filename.
 */
export async function buildExportFile(
  name: string,
  columns: ExportColumn[],
  rows: Array<Record<string, unknown>>,
  format: "csv" | "xlsx",
): Promise<ExportFile> {
  const base = exportBaseName(name);

  if (format === "csv") {
    const header = columns.map((column) => escapeCsv(column.label)).join(",");
    const body = rows.map((row) => columns.map((column) => escapeCsv(row[column.key])).join(",")).join("\r\n");
    return {
      buffer: Buffer.from(`\uFEFF${header}\r\n${body}`, "utf8"),
      filename: `${base}.csv`,
      contentType: "text/csv; charset=utf-8",
    };
  }

  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Infra Inventory System";
  workbook.created = new Date();
  const sheet = workbook.addWorksheet(name.slice(0, 30));
  sheet.columns = columns.map((column) => ({ header: column.label, key: column.key, width: column.width ?? 18 }));
  sheet.getRow(1).font = { bold: true };
  sheet.views = [{ state: "frozen", ySplit: 1 }];
  for (const row of rows) sheet.addRow(row);
  const buffer = Buffer.from(await workbook.xlsx.writeBuffer());

  return {
    buffer,
    filename: `${base}.xlsx`,
    contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  };
}

/** Streams an already-built export file as an attachment. */
export function sendExportFile(res: Response, file: ExportFile): void {
  res.setHeader("content-type", file.contentType);
  res.setHeader("content-disposition", `attachment; filename="${file.filename}"`);
  res.send(file.buffer);
}

/** Builds and streams an export in one step. */
export async function sendExport(
  res: Response,
  name: string,
  columns: ExportColumn[],
  rows: Array<Record<string, unknown>>,
  format: "csv" | "xlsx",
): Promise<void> {
  sendExportFile(res, await buildExportFile(name, columns, rows, format));
}
