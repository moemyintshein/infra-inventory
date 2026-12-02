import type { HealthStatus } from "@prisma/client";

export const STORAGE_HEALTH_WARNING_PERCENT = 80;
export const STORAGE_HEALTH_CRITICAL_PERCENT = 90;

/**
 * Storage arrays often do not expose a health flag. Derive one from used
 * capacity so the inventory never reports “unknown” for a system with usable
 * capacity data. A reported provider status always takes precedence.
 */
export function deriveStorageHealth(
  usagePercent: number | null | undefined,
  totalBytes: number | bigint | null | undefined,
  reported?: HealthStatus | null,
): HealthStatus {
  if (reported && reported !== "unknown") return reported;
  const total = Number(totalBytes ?? 0);
  if (!Number.isFinite(total) || total <= 0) return "unknown";
  const used = Number(usagePercent ?? 0);
  if (!Number.isFinite(used)) return "unknown";
  if (used >= STORAGE_HEALTH_CRITICAL_PERCENT) return "critical";
  if (used >= STORAGE_HEALTH_WARNING_PERCENT) return "warning";
  return "healthy";
}
