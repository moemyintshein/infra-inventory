import type { Request, Response } from "express";
import { Prisma } from "@prisma/client";
import { changePasswordSchema, type ChangePasswordInput, type LoginInput } from "@infravault/shared";
import { env } from "../../config/env";
import { prisma } from "../../lib/prisma";
import { hashPassword, verifyPassword, needsRehash } from "../../lib/password";
import { hashToken, randomToken, randomUuid } from "../../lib/crypto";
import {
  ACCESS_TOKEN_TTL_SECONDS,
  REFRESH_COOKIE_NAME,
  refreshCookieOptions,
  signAccessToken,
} from "../../lib/tokens";
import { revokeUserTokens, getSessionLastActivity, touchSessionActivity } from "../../lib/redis";
import { recordAudit, requestIp } from "../../lib/audit";
import { BadRequestError, UnauthorizedError, ForbiddenError } from "../../lib/errors";
import { logger } from "../../lib/logger";
import { resetLoginLimit } from "../../middleware/rate-limit";
import { getSettings } from "../../lib/settings";
import { authenticateDirectory } from "../directory/directory.service";
import {
  activateOtp,
  startOtpSetup,
  verifyOtpCode,
  verifyRecoveryCode,
} from "./otp.service";
import { otpRequiredForUser } from "../../lib/otp-policy";

const userInclude = {
  roles: {
    include: {
      role: {
        include: {
          permissions: { include: { permission: true } },
        },
      },
    },
  },
} satisfies Prisma.UserInclude;

type UserWithRoles = Prisma.UserGetPayload<{ include: typeof userInclude }>;

export interface SessionUser {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  isActive: boolean;
  mustChangePassword: boolean;
  authSource: "local" | "ad";
  otpEnabled: boolean;
  roles: Array<{ id: string; name: string; slug: string }>;
  permissions: string[];
  lastLoginAt: string | null;
}

export interface AuthResult {
  user: SessionUser;
  accessToken: string;
  expiresIn: number;
  idleTimeoutMinutes: number;
  refreshToken: string;
  refreshMaxAgeMs: number;
}

export interface MfaChallengeResult {
  mfaRequired: true;
  challengeToken: string;
  expiresIn: number;
  mfaEnrollmentRequired: boolean;
}

export type LoginResult = AuthResult | MfaChallengeResult;

export interface MfaEnrollmentResult extends AuthResult {
  recoveryCodes: string[];
}

let dummyHashPromise: Promise<string> | null = null;

function dummyHash(): Promise<string> {
  dummyHashPromise ??= hashPassword(randomUuid());
  return dummyHashPromise;
}

function permissionKeys(user: UserWithRoles): string[] {
  const keys = new Set<string>();
  for (const userRole of user.roles) {
    for (const rolePermission of userRole.role.permissions) {
      keys.add(rolePermission.permission.key);
    }
  }
  return [...keys].sort();
}

function toSessionUser(user: UserWithRoles): SessionUser {
  return {
    id: user.id,
    email: user.email,
    firstName: user.firstName,
    lastName: user.lastName,
    isActive: user.isActive,
    mustChangePassword: user.mustChangePassword,
    authSource: user.authSource,
    otpEnabled: user.otpEnabled,
    roles: user.roles.map((userRole) => ({
      id: userRole.role.id,
      name: userRole.role.name,
      slug: userRole.role.slug,
    })),
    permissions: permissionKeys(user),
    lastLoginAt: user.lastLoginAt ? user.lastLoginAt.toISOString() : null,
  };
}

export function buildAccessToken(
  user: UserWithRoles,
  sessionId?: string,
): { token: string; sessionUser: SessionUser } {
  const sessionUser = toSessionUser(user);
  const token = signAccessToken({
    sub: user.id,
    email: user.email,
    roles: sessionUser.roles.map((role) => role.slug),
    permissions: sessionUser.permissions,
    tokenVersion: user.tokenVersion,
    mustChangePassword: user.mustChangePassword,
    ...(sessionId ? { sid: sessionId } : {}),
  });
  return { token, sessionUser };
}

async function loadUser(where: Prisma.UserWhereUniqueInput): Promise<UserWithRoles | null> {
  return prisma.user.findFirst({
    where: { ...where, deletedAt: null },
    include: userInclude,
  });
}

async function issueRefreshToken(
  userId: string,
  familyId: string,
  req: Request,
): Promise<{ raw: string; maxAgeMs: number }> {
  const raw = randomToken(48);
  const maxAgeMs = env.JWT_REFRESH_TTL_DAYS * 24 * 60 * 60 * 1000;
  await prisma.refreshToken.create({
    data: {
      userId,
      tokenHash: hashToken(raw),
      familyId,
      expiresAt: new Date(Date.now() + maxAgeMs),
      createdByIp: requestIp(req),
      userAgent: req.get("user-agent")?.slice(0, 500) ?? null,
    },
  });
  await touchSessionActivity(familyId);
  return { raw, maxAgeMs };
}

function recordLoginAttempt(input: {
  email: string;
  ip: string | null;
  userAgent: string | null;
  success: boolean;
  failureReason?: string;
}): void {
  prisma.loginAttempt
    .create({
      data: {
        email: input.email.slice(0, 255),
        ipAddress: input.ip,
        userAgent: input.userAgent,
        success: input.success,
        failureReason: input.failureReason ?? null,
      },
    })
    .catch((error) => logger.warn({ err: error }, "Failed to record login attempt"));
}

const CHALLENGE_TTL_SECONDS = 300;
const CHALLENGE_MAX_ATTEMPTS = 5;

async function createAuthChallenge(userId: string, purpose: "mfa" | "enroll", req: Request): Promise<string> {
  const raw = randomToken(32);
  await prisma.authChallenge.create({
    data: {
      userId,
      tokenHash: hashToken(raw),
      purpose,
      expiresAt: new Date(Date.now() + CHALLENGE_TTL_SECONDS * 1000),
      createdByIp: requestIp(req),
      userAgent: req.get("user-agent")?.slice(0, 500) ?? null,
    },
  });
  return raw;
}

async function loadAuthChallenge(raw: string, purpose: "mfa" | "enroll") {
  const challenge = await prisma.authChallenge.findUnique({
    where: { tokenHash: hashToken(raw) },
    include: { user: { include: userInclude } },
  });
  if (
    !challenge ||
    challenge.purpose !== purpose ||
    challenge.usedAt ||
    challenge.expiresAt <= new Date() ||
    challenge.attempts >= CHALLENGE_MAX_ATTEMPTS
  ) {
    throw new UnauthorizedError("This verification challenge has expired. Please sign in again.");
  }
  return challenge;
}

async function recordChallengeFailure(challengeId: string, attempts: number): Promise<void> {
  await prisma.authChallenge.update({
    where: { id: challengeId },
    data: {
      attempts: { increment: 1 },
      ...(attempts + 1 >= CHALLENGE_MAX_ATTEMPTS ? { usedAt: new Date() } : {}),
    },
  });
}

async function consumeAuthChallenge(challengeId: string): Promise<void> {
  await prisma.authChallenge.update({ where: { id: challengeId }, data: { usedAt: new Date() } });
}

async function completeLogin(user: UserWithRoles, req: Request): Promise<AuthResult> {
  const settings = await getSettings();
  const updated = await prisma.user.update({
    where: { id: user.id },
    data: { failedLoginCount: 0, lockedUntil: null, lastLoginAt: new Date() },
    include: userInclude,
  });

  const familyId = randomUuid();
  const { token, sessionUser } = buildAccessToken(updated, familyId);
  const refresh = await issueRefreshToken(updated.id, familyId, req);

  await recordAudit({
    action: "auth.login",
    entityType: "auth",
    entityId: updated.id,
    changes: { email: updated.email, authSource: updated.authSource },
    actor: { id: updated.id, email: updated.email },
    req,
  });
  recordLoginAttempt({
    email: updated.email,
    ip: requestIp(req),
    userAgent: req.get("user-agent")?.slice(0, 500) ?? null,
    success: true,
  });
  await resetLoginLimit(req);

  return {
    user: sessionUser,
    accessToken: token,
    expiresIn: ACCESS_TOKEN_TTL_SECONDS,
    idleTimeoutMinutes: settings.sessionIdleTimeoutMinutes,
    refreshToken: refresh.raw,
    refreshMaxAgeMs: refresh.maxAgeMs,
  };
}

async function beginLogin(user: UserWithRoles, req: Request): Promise<LoginResult> {
  await prisma.user.update({
    where: { id: user.id },
    data: { failedLoginCount: 0, lockedUntil: null },
  });

  const settings = await getSettings();
  const policy = otpRequiredForUser(user, settings.otpPolicy);
  if (!policy.required) return completeLogin(user, req);

  const purpose = user.otpEnabled ? "mfa" : "enroll";
  const challengeToken = await createAuthChallenge(user.id, purpose, req);
  await recordAudit({
    action: purpose === "mfa" ? "auth.mfa_challenge" : "auth.mfa_enrollment_challenge",
    entityType: "auth",
    entityId: user.id,
    changes: { email: user.email, authSource: user.authSource },
    req,
  });
  return {
    mfaRequired: true,
    challengeToken,
    expiresIn: CHALLENGE_TTL_SECONDS,
    mfaEnrollmentRequired: purpose === "enroll",
  };
}

async function loginWithDirectory(login: string, password: string, req: Request): Promise<LoginResult> {
  let profile;
  try {
    profile = await authenticateDirectory(login, password);
  } catch (error) {
    recordLoginAttempt({
      email: login,
      ip: requestIp(req),
      userAgent: req.get("user-agent")?.slice(0, 500) ?? null,
      success: false,
      failureReason: "directory",
    });
    await recordAudit({
      action: "auth.login_failed",
      entityType: "auth",
      entityId: null,
      changes: { email: login, reason: error instanceof Error ? error.message : "directory", provider: "ad" },
      req,
    });
    if (error instanceof ForbiddenError) throw error;
    throw new UnauthorizedError("Invalid email, domain username or password");
  }

  let user = await prisma.user.findFirst({
    where: {
      deletedAt: null,
      OR: [{ directoryId: profile.directoryId }, { email: profile.email }],
    },
    include: userInclude,
  });

  if (user && user.authSource === "local") {
    throw new UnauthorizedError("A local account already uses this email. Contact an administrator to link the accounts.");
  }

  if (!user) {
    const config = await prisma.directoryConfig.findUnique({ where: { id: "default" }, select: { jitProvision: true } });
    if (!config?.jitProvision) {
      throw new UnauthorizedError("Your directory account is not provisioned. Contact an administrator.");
    }
    user = await prisma.user.create({
      data: {
        email: profile.email,
        passwordHash: null,
        authSource: "ad",
        directoryId: profile.directoryId,
        directoryDn: profile.directoryDn,
        firstName: profile.firstName,
        lastName: profile.lastName,
        isActive: true,
        mustChangePassword: false,
        roles: { create: profile.roleIds.map((roleId) => ({ roleId })) },
      },
      include: userInclude,
    });
    await recordAudit({
      action: "auth.directory_user_created",
      entityType: "user",
      entityId: user.id,
      changes: { email: user.email, directoryDn: profile.directoryDn, roleIds: profile.roleIds },
      req,
    });
  } else {
    const currentRoles = user.roles.map((userRole) => userRole.role.id).sort().join(",");
    const nextRoles = [...profile.roleIds].sort().join(",");
    const rolesChanged = currentRoles !== nextRoles;
    user = await prisma.$transaction(async (tx) => {
      if (rolesChanged) {
        await tx.userRole.deleteMany({ where: { userId: user!.id } });
        await tx.userRole.createMany({
          data: profile.roleIds.map((roleId) => ({ userId: user!.id, roleId })),
        });
      }
      return tx.user.update({
        where: { id: user!.id },
        data: {
          authSource: "ad",
          directoryId: profile.directoryId,
          directoryDn: profile.directoryDn,
          firstName: profile.firstName,
          lastName: profile.lastName,
          isActive: true,
          mustChangePassword: false,
          ...(rolesChanged ? { tokenVersion: { increment: 1 } } : {}),
        },
        include: userInclude,
      });
    });
  }

  return beginLogin(user, req);
}

export async function login(input: LoginInput, req: Request): Promise<LoginResult> {
  const ip = requestIp(req);
  const userAgent = req.get("user-agent")?.slice(0, 500) ?? null;
  const email = input.email.trim().toLowerCase();
  const user = await loadUser({ email });

  if (user && user.authSource === "ad") {
    return loginWithDirectory(input.email, input.password, req);
  }

  if (user) {
    if (!user.passwordHash) {
      recordLoginAttempt({ email, ip, userAgent, success: false, failureReason: "no_password" });
      throw new UnauthorizedError("Invalid email or password");
    }

    if (!user.isActive) {
      recordLoginAttempt({ email, ip, userAgent, success: false, failureReason: "inactive" });
      throw new ForbiddenError("This account is disabled. Contact an administrator.");
    }

    if (user.lockedUntil && user.lockedUntil > new Date()) {
      recordLoginAttempt({ email, ip, userAgent, success: false, failureReason: "locked" });
      throw new ForbiddenError("This account is temporarily locked due to failed sign-in attempts");
    }

    const valid = await verifyPassword(user.passwordHash, input.password);
    if (!valid) {
      const failed = user.failedLoginCount + 1;
      const shouldLock = failed >= env.LOGIN_MAX_ATTEMPTS;
      await prisma.user.update({
        where: { id: user.id },
        data: {
          failedLoginCount: failed,
          lockedUntil: shouldLock ? new Date(Date.now() + env.LOGIN_LOCK_MINUTES * 60_000) : null,
        },
      });
      recordLoginAttempt({ email, ip, userAgent, success: false, failureReason: "bad_password" });
      await recordAudit({
        action: "auth.login_failed",
        entityType: "auth",
        entityId: user.id,
        changes: { email, reason: "bad_password", failedAttempts: failed },
        req,
        actor: { id: user.id, email: user.email },
      });
      throw new UnauthorizedError("Invalid email or password");
    }

    const passwordHash = needsRehash(user.passwordHash) ? await hashPassword(input.password) : undefined;
    const refreshed = passwordHash
      ? await prisma.user.update({ where: { id: user.id }, data: { passwordHash }, include: userInclude })
      : user;
    return beginLogin(refreshed, req);
  }

  const directory = await prisma.directoryConfig.findUnique({ where: { id: "default" }, select: { enabled: true } });
  if (directory?.enabled) {
    return loginWithDirectory(input.email, input.password, req);
  }

  // Equalise timing with a real verification so unknown emails are not distinguishable.
  await verifyPassword(await dummyHash(), input.password);
  recordLoginAttempt({ email, ip, userAgent, success: false, failureReason: "unknown_email" });
  await recordAudit({
    action: "auth.login_failed",
    entityType: "auth",
    entityId: null,
    changes: { email, reason: "unknown_email" },
    req,
  });
  throw new UnauthorizedError("Invalid email or password");
}

export async function startAuthenticationEnrollment(challengeToken: string) {
  const challenge = await loadAuthChallenge(challengeToken, "enroll");
  return startOtpSetup(challenge.userId);
}

export async function verifyMfaChallenge(
  challengeToken: string,
  code: string,
  req: Request,
  recovery = false,
): Promise<AuthResult> {
  const challenge = await loadAuthChallenge(challengeToken, "mfa");
  const valid = recovery
    ? await verifyRecoveryCode(challenge.userId, code)
    : await verifyOtpCode(challenge.user, code);

  if (!valid) {
    await recordChallengeFailure(challenge.id, challenge.attempts);
    await recordAudit({
      action: "auth.mfa_failed",
      entityType: "auth",
      entityId: challenge.userId,
      changes: { email: challenge.user.email, recovery },
      req,
    });
    throw new UnauthorizedError("The authenticator code is not valid");
  }

  await consumeAuthChallenge(challenge.id);
  return completeLogin(challenge.user, req);
}

export async function completeAuthenticationEnrollment(
  challengeToken: string,
  code: string,
  req: Request,
): Promise<MfaEnrollmentResult> {
  const challenge = await loadAuthChallenge(challengeToken, "enroll");
  try {
    const activation = await activateOtp(challenge.userId, code);
    await consumeAuthChallenge(challenge.id);
    const result = await completeLogin(challenge.user, req);
    return { ...result, recoveryCodes: activation.recoveryCodes };
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      await recordChallengeFailure(challenge.id, challenge.attempts);
    }
    throw error;
  }
}



export async function rotateRefreshToken(rawToken: string, req: Request): Promise<AuthResult> {
  const tokenHash = hashToken(rawToken);
  const stored = await prisma.refreshToken.findUnique({ where: { tokenHash } });

  if (!stored) {
    throw new UnauthorizedError("Invalid session. Please sign in again.");
  }

  // Re-use of a rotated token means the token was stolen: revoke the family.
  if (stored.revokedAt) {
    await prisma.refreshToken.updateMany({
      where: { familyId: stored.familyId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    await recordAudit({
      action: "auth.refresh_reuse_detected",
      entityType: "auth",
      entityId: stored.userId,
      changes: { familyId: stored.familyId },
      req,
    });
    throw new UnauthorizedError("Your session is no longer valid. Please sign in again.");
  }

  if (stored.expiresAt <= new Date()) {
    await prisma.refreshToken.update({ where: { id: stored.id }, data: { revokedAt: new Date() } });
    throw new UnauthorizedError("Your session has expired. Please sign in again.");
  }

  const user = await loadUser({ id: stored.userId });
  if (!user || !user.isActive) {
    throw new UnauthorizedError("This account is no longer active");
  }

  const settings = await getSettings();
  const lastActivity = await getSessionLastActivity(stored.familyId);
  const timeoutMs = settings.sessionIdleTimeoutMinutes * 60_000;
  // Without an activity marker (for example after a Redis restart), fall back to
  // the token's creation time. Include an access-token cushion so an active
  // session is not rejected when the configured timeout is shorter than the TTL.
  const effectiveTimeoutMs =
    lastActivity === null
      ? Math.max(timeoutMs, (ACCESS_TOKEN_TTL_SECONDS + 60) * 1000)
      : timeoutMs;

  if (Date.now() - (lastActivity ?? stored.createdAt.getTime()) >= effectiveTimeoutMs) {
    await prisma.refreshToken.updateMany({
      where: { familyId: stored.familyId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    await recordAudit({
      action: "auth.idle_timeout",
      entityType: "auth",
      entityId: user.id,
      changes: { idleTimeoutMinutes: settings.sessionIdleTimeoutMinutes },
      req,
      actor: { id: user.id, email: user.email },
    });
    throw new UnauthorizedError("Your session expired due to inactivity. Please sign in again.", {
      reason: "idle_timeout",
    });
  }

  const next = await issueRefreshToken(user.id, stored.familyId, req);
  await prisma.refreshToken.update({
    where: { id: stored.id },
    data: { revokedAt: new Date(), replacedById: null },
  });

  const { token, sessionUser } = buildAccessToken(user, stored.familyId);

  return {
    user: sessionUser,
    accessToken: token,
    expiresIn: ACCESS_TOKEN_TTL_SECONDS,
    idleTimeoutMinutes: settings.sessionIdleTimeoutMinutes,
    refreshToken: next.raw,
    refreshMaxAgeMs: next.maxAgeMs,
  };
}

export async function logout(rawToken: string | undefined, req: Request): Promise<void> {
  if (!rawToken) return;
  const tokenHash = hashToken(rawToken);
  const stored = await prisma.refreshToken.findUnique({ where: { tokenHash } });
  if (stored && !stored.revokedAt) {
    await prisma.refreshToken.update({ where: { id: stored.id }, data: { revokedAt: new Date() } });
    await recordAudit({
      action: "auth.logout",
      entityType: "auth",
      entityId: stored.userId,
      req,
      actor: { id: stored.userId, email: "" },
    });
  }
}

export async function logoutAll(userId: string, email: string, req: Request): Promise<void> {
  const user = await prisma.user.update({
    where: { id: userId },
    data: { tokenVersion: { increment: 1 } },
    select: { tokenVersion: true },
  });
  await prisma.refreshToken.updateMany({
    where: { userId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  await revokeUserTokens(userId, user.tokenVersion);
  await recordAudit({
    action: "auth.logout_all",
    entityType: "auth",
    entityId: userId,
    req,
    actor: { id: userId, email },
  });
}

export async function currentUser(userId: string): Promise<SessionUser> {
  const user = await loadUser({ id: userId });
  if (!user || !user.isActive) throw new UnauthorizedError("Account is no longer active");
  return toSessionUser(user);
}

export async function updateProfile(
  userId: string,
  input: { firstName?: string; lastName?: string; email?: string },
  req: Request,
): Promise<SessionUser> {
  const existing = await prisma.user.findUnique({ where: { id: userId } });
  if (!existing) throw new UnauthorizedError("Account not found");

  // Profile changes that alter identity require a fresh login; keep it simple:
  // names are self-service, email and roles are administrator-only.
  const updated = await prisma.user.update({
    where: { id: userId },
    data: {
      firstName: input.firstName ?? existing.firstName,
      lastName: input.lastName ?? existing.lastName,
    },
    include: userInclude,
  });
  await recordAudit({
    action: "user.profile_updated",
    entityType: "user",
    entityId: userId,
    changes: { firstName: input.firstName, lastName: input.lastName },
    actor: { id: userId, email: updated.email },
    req,
  });
  return toSessionUser(updated);
}

export async function changePassword(input: ChangePasswordInput, userId: string, req: Request): Promise<void> {
  const parsed = changePasswordSchema.parse(input);
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw new UnauthorizedError("Account not found");
  if (user.authSource === "ad") {
    throw new ForbiddenError("Your password is managed by Active Directory and cannot be changed here");
  }
  if (!user.passwordHash) throw new BadRequestError("This account has no local password");

  const valid = await verifyPassword(user.passwordHash, parsed.currentPassword);
  if (!valid) throw new BadRequestError("The current password is incorrect");

  if (await verifyPassword(user.passwordHash, parsed.newPassword)) {
    throw new BadRequestError("The new password must be different from the current password");
  }

  const passwordHash = await hashPassword(parsed.newPassword);
  const updated = await prisma.user.update({
    where: { id: userId },
    data: {
      passwordHash,
      mustChangePassword: false,
      tokenVersion: { increment: 1 },
      failedLoginCount: 0,
      lockedUntil: null,
    },
  });

  // Every existing session must re-authenticate with the new password.
  await prisma.refreshToken.updateMany({
    where: { userId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  await revokeUserTokens(userId, updated.tokenVersion);

  await recordAudit({
    action: "auth.password_changed",
    entityType: "user",
    entityId: userId,
    actor: { id: userId, email: updated.email },
    req,
  });
}

export function setRefreshCookie(res: Response, token: string, maxAgeMs: number): void {
  res.cookie(REFRESH_COOKIE_NAME, token, { ...refreshCookieOptions(maxAgeMs) });
}

export function clearRefreshCookie(res: Response): void {
  res.clearCookie(REFRESH_COOKIE_NAME, { ...refreshCookieOptions(0), maxAge: undefined });
}
