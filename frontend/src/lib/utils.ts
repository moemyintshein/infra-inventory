import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import { formatDistanceToNowStrict, format, parseISO } from "date-fns";
import { labelFor } from "@infravault/shared";

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

export function humanize(value: string | null | undefined): string {
  return labelFor(value);
}

export function formatBytes(input: string | number | null | undefined, decimals = 1): string {
  if (input === null || input === undefined || input === "") return "—";
  const bytes = typeof input === "string" ? Number(input) : input;
  if (!Number.isFinite(bytes) || bytes <= 0) return bytes === 0 ? "0 B" : "—";
  const units = ["B", "KB", "MB", "GB", "TB", "PB", "EB"];
  const exponent = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const scaled = bytes / 1024 ** exponent;
  return `${scaled.toFixed(exponent === 0 ? 0 : decimals)} ${units[exponent]}`;
}

export function toGigabytes(input: string | number | null | undefined): string {
  if (input === null || input === undefined || input === "") return "";
  const numeric = typeof input === "string" ? Number(input) : input;
  return String(Math.round(numeric / 1024 ** 3));
}

export function fromGigabytes(gb: string | number | null | undefined): number | undefined {
  if (gb === null || gb === undefined || gb === "") return undefined;
  const numeric = typeof gb === "string" ? Number(gb) : gb;
  return Number.isFinite(numeric) ? Math.round(numeric * 1024 ** 3) : undefined;
}

/** Converts megabytes to gigabytes, rounded to two decimals. */
export function mbToGb(input: string | number | null | undefined): number | null {
  if (input === null || input === undefined || input === "") return null;
  const mb = typeof input === "string" ? Number(input) : input;
  if (!Number.isFinite(mb)) return null;
  return Math.round((mb / 1024) * 100) / 100;
}

/** Converts gigabytes to whole megabytes. */
export function gbToMb(input: string | number | null | undefined): number | null {
  if (input === null || input === undefined || input === "") return null;
  const gb = typeof input === "string" ? Number(input) : input;
  if (!Number.isFinite(gb)) return null;
  return Math.round(gb * 1024);
}

/** Formats a megabyte value as gigabytes, e.g. 131072 -> "128 GB". */
export function formatMemory(input: string | number | null | undefined): string {
  const gb = mbToGb(input);
  return gb === null ? "—" : `${gb} GB`;
}

export function formatDate(value: string | Date | null | undefined, pattern = "dd MMM yyyy"): string {
  if (!value) return "—";
  try {
    const date = typeof value === "string" ? parseISO(value) : value;
    return format(date, pattern);
  } catch {
    return "—";
  }
}

export function formatDateTime(value: string | Date | null | undefined): string {
  return formatDate(value, "dd MMM yyyy, HH:mm");
}

export function relativeTime(value: string | Date | null | undefined): string {
  if (!value) return "—";
  try {
    const date = typeof value === "string" ? parseISO(value) : value;
    return `${formatDistanceToNowStrict(date)} ago`;
  } catch {
    return "—";
  }
}

export function initials(first?: string, last?: string, fallback = "?"): string {
  const value = `${first?.[0] ?? ""}${last?.[0] ?? ""}`.trim();
  return value ? value.toUpperCase() : fallback;
}

export function pluralize(count: number, singular: string, plural?: string): string {
  return `${count} ${count === 1 ? singular : (plural ?? `${singular}s`)}`;
}

export function truncate(value: string | null | undefined, length = 60): string {
  if (!value) return "—";
  return value.length > length ? `${value.slice(0, length)}…` : value;
}

export function percent(value: number | null | undefined): string {
  if (value === null || value === undefined) return "—";
  return `${Number(value).toFixed(1)}%`;
}

export function titleCase(value: string): string {
  return value
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, (character) => character.toUpperCase());
}
