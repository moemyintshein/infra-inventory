import crypto from "node:crypto";
import type { Request } from "express";
import { generateSecret, generateURI, verify } from "otplib";
import type { Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { decryptSecret, encryptSecret, hashToken } from "../../lib/crypto";
import { recordAudit, type AuditActor } from "../../lib/audit";
import { revokeUserTokens } from "../../lib/redis";
import { BadRequestError, UnauthorizedError } from "../../lib/errors";
import { normalizeRecoveryCode } from "../../lib/otp-policy";

export interface OtpUser {
  id: string;
  email: string;
  otpSecret: string | null;
  otpEnabled: boolean;
  otpLastUsedStep: number | null;
  recoveryCodes: Prisma.JsonValue | null;
  roles: Array<{ role: { slug: string } }>;
}

function recoveryCodeHashes(value: Prisma.JsonValue | null): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((entry): entry is string => typeof entry === "string");
}

async function verifyTotpStep(secret: string, code: string, lastStep: number | null): Promise<number | null> {
  if (!/^\d{6}$/.test(code.trim())) return null;
  try {
    const result = await verify({
      secret,
      token: code.trim(),
      epochTolerance: 30,
      ...(lastStep ? { afterTimeStep: lastStep } : {}),
    });
    if (!result.valid) return null;
    if ("timeStep" in result && typeof result.timeStep === "number") return result.timeStep;
    return Math.floor(Date.now() / 30_000);
  } catch {
    return null;
  }
}

function generateRecoveryCodes(count = 10): { plain: string[]; hashes: string[] } {
  const plain: string[] = [];
  for (let index = 0; index < count; index += 1) {
    const raw = crypto.randomBytes(5).toString("hex").toUpperCase();
    const code = `${raw.slice(0, 5)}-${raw.slice(5)}`;
    plain.push(code);
  }
  return { plain, hashes: plain.map((code) => hashToken(normalizeRecoveryCode(code))) };
}

export async function startOtpSetup(userId: string) {
  const user = await prisma.user.findFirst({ where: { id: userId, deletedAt: null }, include: { roles: { include: { role: true } } } });
  if (!user) throw new BadRequestError("User not found");
  if (user.otpEnabled) throw new BadRequestError("Two-factor authentication is already enabled");

  let secret: string;
  if (user.otpSecret) {
    secret = decryptSecret(user.otpSecret);
  } else {
    secret = generateSecret();
    await prisma.user.update({ where: { id: user.id }, data: { otpSecret: encryptSecret(secret) } });
  }

  const settings = await prisma.systemSetting.findUnique({ where: { key: "security.otpIssuer" } });
  const issuer = typeof settings?.value === "string" && settings.value.trim() ? settings.value : "Infra Inventory System";
  const uri = generateURI({ issuer, label: user.email, secret });

  return { secret, uri };
}

export async function activateOtp(userId: string, code: string) {
  const user = await prisma.user.findFirst({ where: { id: userId, deletedAt: null } });
  if (!user) throw new BadRequestError("User not found");
  if (user.otpEnabled) throw new BadRequestError("Two-factor authentication is already enabled");
  if (!user.otpSecret) throw new BadRequestError("Start the two-factor setup first");
  if (!/^\d{6}$/.test(code.trim())) throw new UnauthorizedError("The authenticator code is not valid");

  const secret = decryptSecret(user.otpSecret);
  const timeStep = await verifyTotpStep(secret, code, user.otpLastUsedStep);
  if (timeStep === null) throw new UnauthorizedError("The authenticator code is not valid");

  const recovery = generateRecoveryCodes();
  await prisma.user.update({
    where: { id: user.id },
    data: {
      otpEnabled: true,
      otpEnrolledAt: new Date(),
      // Do not mark the activation code as the last login step; the user may
      // sign in immediately with a code from the same 30-second window.
      otpLastUsedStep: null,
      recoveryCodes: recovery.hashes,
    },
  });

  await recordAudit({
    action: "auth.otp_enabled",
    entityType: "user",
    entityId: user.id,
    changes: { email: user.email },
    actor: { id: user.id, email: user.email },
    req: undefined,
  });

  return { recoveryCodes: recovery.plain };
}

export async function verifyOtpCode(user: OtpUser, code: string): Promise<boolean> {
  if (!user.otpEnabled || !user.otpSecret) return false;
  const secret = decryptSecret(user.otpSecret);
  const timeStep = await verifyTotpStep(secret, code, user.otpLastUsedStep);
  if (timeStep === null) return false;
  await prisma.user.update({ where: { id: user.id }, data: { otpLastUsedStep: timeStep } });
  return true;
}

export async function verifyRecoveryCode(userId: string, code: string): Promise<boolean> {
  const user = await prisma.user.findFirst({ where: { id: userId, deletedAt: null } });
  if (!user || !user.otpEnabled) return false;
  const hashes = recoveryCodeHashes(user.recoveryCodes);
  if (hashes.length === 0) return false;

  const candidate = hashToken(normalizeRecoveryCode(code));
  const index = hashes.findIndex((hash) => {
    if (hash.length !== candidate.length) return false;
    return crypto.timingSafeEqual(Buffer.from(hash), Buffer.from(candidate));
  });
  if (index < 0) return false;

  hashes.splice(index, 1);
  await prisma.user.update({ where: { id: userId }, data: { recoveryCodes: hashes } });
  return true;
}

export async function disableOtp(userId: string, code: string): Promise<void> {
  const user = await prisma.user.findFirst({ where: { id: userId, deletedAt: null }, include: { roles: { include: { role: true } } } });
  if (!user) throw new BadRequestError("User not found");
  if (!user.otpEnabled) return;

  const valid = (await verifyOtpCode(user, code)) || (await verifyRecoveryCode(user.id, code));
  if (!valid) throw new UnauthorizedError("Enter a valid authenticator or recovery code");

  await prisma.user.update({
    where: { id: user.id },
    data: {
      otpEnabled: false,
      otpSecret: null,
      otpEnrolledAt: null,
      otpLastUsedStep: null,
      recoveryCodes: [],
    },
  });
  await recordAudit({
    action: "auth.otp_disabled",
    entityType: "user",
    entityId: user.id,
    changes: { email: user.email },
    actor: { id: user.id, email: user.email },
    req: undefined,
  });
}

export async function regenerateRecoveryCodes(userId: string, code: string): Promise<string[]> {
  const user = await prisma.user.findFirst({ where: { id: userId, deletedAt: null }, include: { roles: { include: { role: true } } } });
  if (!user) throw new BadRequestError("User not found");
  if (!user.otpEnabled) throw new BadRequestError("Two-factor authentication is not enabled");

  const valid = (await verifyOtpCode(user, code)) || (await verifyRecoveryCode(user.id, code));
  if (!valid) throw new UnauthorizedError("Enter a valid authenticator or recovery code");

  const recovery = generateRecoveryCodes();
  await prisma.user.update({ where: { id: user.id }, data: { recoveryCodes: recovery.hashes } });
  return recovery.plain;
}

export async function resetUserOtp(userId: string, actor: AuditActor, req: Request): Promise<void> {
  const user = await prisma.user.findFirst({ where: { id: userId, deletedAt: null } });
  if (!user) throw new BadRequestError("User not found");
  await prisma.user.update({
    where: { id: userId },
    data: {
      otpEnabled: false,
      otpSecret: null,
      otpEnrolledAt: null,
      otpLastUsedStep: null,
      recoveryCodes: [],
      tokenVersion: { increment: 1 },
    },
    select: { tokenVersion: true },
  }).then(async (updated) => {
    await prisma.refreshToken.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
    await revokeUserTokens(userId, updated.tokenVersion);
  });
  await recordAudit({
    action: "auth.otp_reset",
    entityType: "user",
    entityId: userId,
    changes: { email: user.email },
    actor,
    req,
  });
}
