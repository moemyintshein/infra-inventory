import { SYSTEM_SETTING_KEYS } from "@infravault/shared";
import { prisma } from "./prisma";

export type UniquenessStrategy = "assetTag" | "serialNumber" | "hostname" | "assetTagOrSerial";
export type OtpPolicy = "off" | "optional" | "admins" | "all";

export interface SystemSettings {
  assetUniqueness: UniquenessStrategy;
  allowOverwriteManualFields: boolean;
  archivedAssetsRetentionDays: number;
  sessionIdleTimeoutMinutes: number;
  otpPolicy: OtpPolicy;
  otpIssuer: string;
}

const DEFAULT_SESSION_IDLE_TIMEOUT_MINUTES = 60;

const DEFAULTS: SystemSettings = {
  assetUniqueness: "assetTagOrSerial",
  allowOverwriteManualFields: false,
  archivedAssetsRetentionDays: 365,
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
    description: "Days an archived asset is retained before it can be purged",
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
  const idleTimeout = byKey.get(SYSTEM_SETTING_KEYS.sessionIdleTimeout);
  const otpPolicy = byKey.get(SYSTEM_SETTING_KEYS.otpPolicy);
  const otpIssuer = byKey.get(SYSTEM_SETTING_KEYS.otpIssuer);

  return {
    assetUniqueness: isStrategy(strategy) ? strategy : DEFAULTS.assetUniqueness,
    allowOverwriteManualFields: typeof overwrite === "boolean" ? overwrite : DEFAULTS.allowOverwriteManualFields,
    archivedAssetsRetentionDays:
      typeof retention === "number" ? retention : DEFAULTS.archivedAssetsRetentionDays,
    sessionIdleTimeoutMinutes: isIdleTimeout(idleTimeout)
      ? idleTimeout
      : DEFAULTS.sessionIdleTimeoutMinutes,
    otpPolicy: isOtpPolicy(otpPolicy) ? otpPolicy : DEFAULTS.otpPolicy,
    otpIssuer: typeof otpIssuer === "string" && otpIssuer.trim() ? otpIssuer : DEFAULTS.otpIssuer,
  };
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
