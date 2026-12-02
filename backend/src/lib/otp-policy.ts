export type OtpPolicy = "off" | "optional" | "admins" | "all";

export interface OtpPolicyUser {
  otpEnabled: boolean;
  roles: Array<{ role: { slug: string } }>;
}

export function otpRequiredForUser(
  user: OtpPolicyUser,
  policy: OtpPolicy,
): { required: boolean; enrollmentRequired: boolean } {
  if (user.otpEnabled) return { required: true, enrollmentRequired: false };
  if (policy === "all") return { required: true, enrollmentRequired: true };
  if (policy === "admins" && user.roles.some((role) => role.role.slug === "administrator")) {
    return { required: true, enrollmentRequired: true };
  }
  return { required: false, enrollmentRequired: false };
}

export function normalizeRecoveryCode(code: string): string {
  return code.replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
}
