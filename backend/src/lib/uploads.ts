import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import multer from "multer";
import { env } from "../config/env";
import { BadRequestError } from "./errors";

const ALLOWED_MIME = new Set([
  "text/plain",
  "text/markdown",
  "text/csv",
  "application/pdf",
  "application/json",
  "application/zip",
  "application/x-zip-compressed",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-excel",
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
]);

export function uploadRoot(): string {
  return path.resolve(env.UPLOAD_DIR);
}

export function ensureUploadDir(...segments: string[]): string {
  const target = path.join(uploadRoot(), ...segments);
  fs.mkdirSync(target, { recursive: true });
  return target;
}

function storageFor(bucket: string) {
  return multer.diskStorage({
    destination(_req, _file, callback) {
      try {
        callback(null, ensureUploadDir(bucket));
      } catch (error) {
        callback(error as Error, "");
      }
    },
    filename(_req, file, callback) {
      const ext = path.extname(file.originalname).slice(0, 12).replace(/[^A-Za-z0-9.]/g, "");
      callback(null, `${Date.now()}-${crypto.randomUUID()}${ext}`);
    },
  });
}

function fileFilter(_req: unknown, file: Express.Multer.File, callback: multer.FileFilterCallback) {
  if (!ALLOWED_MIME.has(file.mimetype)) {
    callback(new BadRequestError(`File type ${file.mimetype} is not allowed`));
    return;
  }
  callback(null, true);
}

export function documentUpload() {
  return multer({
    storage: storageFor("documents"),
    limits: { fileSize: env.MAX_UPLOAD_MB * 1024 * 1024, files: 1 },
    fileFilter,
  });
}

export function assetUpload() {
  return multer({
    storage: storageFor("assets"),
    limits: { fileSize: env.MAX_UPLOAD_MB * 1024 * 1024, files: 1 },
    fileFilter,
  });
}

export function maintenanceUpload() {
  return multer({
    storage: storageFor("maintenance"),
    limits: { fileSize: env.MAX_UPLOAD_MB * 1024 * 1024, files: 1 },
    fileFilter,
  });
}

export function importUpload() {
  return multer({
    storage: storageFor("imports"),
    limits: { fileSize: env.MAX_UPLOAD_MB * 1024 * 1024, files: 1 },
    fileFilter(_req, file, callback) {
      const allowed = [
        "text/csv",
        "application/csv",
        "application/vnd.ms-excel",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      ];
      const extension = path.extname(file.originalname).toLowerCase();
      if (!allowed.includes(file.mimetype) && ![".csv", ".xlsx", ".xls"].includes(extension)) {
        callback(new BadRequestError("Only CSV and XLSX files are supported"));
        return;
      }
      callback(null, true);
    },
  });
}

/** Resolves a stored relative path, rejecting traversal outside the upload root. */
export function resolveStoredPath(relativePath: string): string {
  const absolute = path.resolve(uploadRoot(), relativePath);
  const root = uploadRoot();
  if (!absolute.startsWith(root + path.sep) && absolute !== root) {
    throw new BadRequestError("Invalid file path");
  }
  if (!fs.existsSync(absolute)) {
    throw new BadRequestError("The stored file no longer exists");
  }
  return absolute;
}

export function removeStoredFile(relativePath: string): void {
  try {
    const absolute = path.resolve(uploadRoot(), relativePath);
    if (absolute.startsWith(uploadRoot() + path.sep) && fs.existsSync(absolute)) {
      fs.unlinkSync(absolute);
    }
  } catch {
    // Attachment cleanup is best-effort; the database row is still removed.
  }
}

export function relativeStoredPath(absolutePath: string): string {
  return path.relative(uploadRoot(), absolutePath);
}
