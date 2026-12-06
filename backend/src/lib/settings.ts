import { SYSTEM_SETTING_KEYS } from "@infravault/shared";
import { prisma } from "./prisma";

export type UniquenessStrategy = "assetTag" | "serialNumber" | "hostname" | "assetTagOrSerial";
export type OtpPolicy = "off" | "optional" | "admins" | "all";

export interface SystemSettings {
  assetUniqueness: UniquenessStrategy;
  allowOverwriteManualFields: boolean;
  archivedAssetsRetentionDays: number;
  retentionPurgeEnabled: boolean;
  staleDays: number;
  sessionIdleTimeoutMinutes: number;
  otpPolicy: OtpPolicy;
  otpIssuer: string;
}

const DEFAULT_SESSION_IDLE_TIMEOUT_MINUTES = 60;
const DEFAULT_STALE_DAYS = 30;

const DEFAULTS: SystemSettings = {
  assetUniqueness: "assetTagOrSerial",
  allowOverwriteManualFields: false,
  archivedAssetsRetentionDays: 365,
  retentionPurgeEnabled: false,
  staleDays: DEFAULT_STALE_DAYS,
  sessionIdleTimeoutMinutes: DEFAULT_SESSION_IDLE_TIMEOUT_MINUTES,
  otpPolicy: "optional",
  otpIssuer: "Infra Inventory System",
};

export const SETTING_DEFAULTS: Array<{ key: string; value: unknown; description: string }> = [
  {
    key: SYSTEM_SETTING_KEYS.assetUniqueness,
    value: DEFAULTS.assetUniqueness,
    description: "Identifiers used to detect duplicate assets: assetTag, serialNumber, hostname or assetTagOrSerial",
  },
  {
    key: SYSTEM_SETTING_KEYS.discoveryOverwriteManual,
    value: DEFAULTS.allowOverwriteManualFields,
    description: "Allow discovery to overwrite fields that were last edited manually",
  },
  {
    key: SYSTEM_SETTING_KEYS.retentionAssets,
    value: DEFAULTS.archivedAssetsRetentionDays,
    description: "Days an archived or deleted asset is retained before it can be purged",
  },
  {
    key: SYSTEM_SETTING_KEYS.retentionPurgeEnabled,
    value: DEFAULTS.retentionPurgeEnabled,
    description: "Run the scheduled retention purge daily for soft-deleted assets (archived assets require manual confirmation)",
  },
  {
    key: SYSTEM_SETTING_KEYS.discoveryStaleDays,
    value: DEFAULTS.staleDays,
    description: "Days since the last successful discovery before a discovered asset is considered stale (1-3650)",
  },
  {
    key: SYSTEM_SETTING_KEYS.sessionIdleTimeout,
    value: DEFAULTS.sessionIdleTimeoutMinutes,
    description: "Minutes of inactivity before a browser session is signed out (5-1440)",
  },
  {
    key: SYSTEM_SETTING_KEYS.otpPolicy,
    value: DEFAULTS.otpPolicy,
    description: "Two-factor authentication policy: off, optional, admins only or all users",
  },
  {
    key: SYSTEM_SETTING_KEYS.otpIssuer,
    value: DEFAULTS.otpIssuer,
    description: "Issuer name shown in authenticator apps",
  },
];

export async function getSettings(): Promise<SystemSettings> {
  const rows = await prisma.systemSetting.findMany();
  const byKey = new Map(rows.map((row) => [row.key, row.value]));

  const strategy = byKey.get(SYSTEM_SETTING_KEYS.assetUniqueness);
  const overwrite = byKey.get(SYSTEM_SETTING_KEYS.discoveryOverwriteManual);
  const retention = byKey.get(SYSTEM_SETTING_KEYS.retentionAssets);
  const purgeEnabled = byKey.get(SYSTEM_SETTING_KEYS.retentionPurgeEnabled);
  const staleDays = byKey.get(SYSTEM_SETTING_KEYS.discoveryStaleDays);
  const idleTimeout = byKey.get(SYSTEM_SETTING_KEYS.sessionIdleTimeout);
  const otpPolicy = byKey.get(SYSTEM_SETTING_KEYS.otpPolicy);
  const otpIssuer = byKey.get(SYSTEM_SETTING_KEYS.otpIssuer);

  return {
    assetUniqueness: isStrategy(strategy) ? strategy : DEFAULTS.assetUniqueness,
    allowOverwriteManualFields: typeof overwrite === "boolean" ? overwrite : DEFAULTS.allowOverwriteManualFields,
    archivedAssetsRetentionDays:
      typeof retention === "number" ? retention : DEFAULTS.archivedAssetsRetentionDays,
    retentionPurgeEnabled:
      typeof purgeEnabled === "boolean" ? purgeEnabled : DEFAULTS.retentionPurgeEnabled,
    staleDays: isStaleDays(staleDays) ? staleDays : DEFAULTS.staleDays,
    sessionIdleTimeoutMinutes: isIdleTimeout(idleTimeout)
      ? idleTimeout
      : DEFAULTS.sessionIdleTimeoutMinutes,
    otpPolicy: isOtpPolicy(otpPolicy) ? otpPolicy : DEFAULTS.otpPolicy,
    otpIssuer: typeof otpIssuer === "string" && otpIssuer.trim() ? otpIssuer : DEFAULTS.otpIssuer,
  };
}

function isStaleDays(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 3650;
}

function isIdleTimeout(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 5 && value <= 1440;
}

function isOtpPolicy(value: unknown): value is OtpPolicy {
  return value === "off" || value === "optional" || value === "admins" || value === "all";
}

function isStrategy(value: unknown): value is UniquenessStrategy {
  return value === "assetTag" || value === "serialNumber" || value === "hostname" || value === "assetTagOrSerial";
}
