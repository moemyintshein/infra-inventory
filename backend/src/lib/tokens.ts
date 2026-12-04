import jwt from "jsonwebtoken";
import { env } from "../config/env";

export interface AccessTokenPayload {
  sub: string;
  email: string;
  roles: string[];
  permissions: string[];
  tokenVersion: number;
  mustChangePassword: boolean;
  /** Browser session id (refresh-token family) used for idle-timeout tracking. */
  sid?: string;
  typ: "access";
  iss: string;
  iat: number;
  exp: number;
}

export type AccessTokenInput = Omit<AccessTokenPayload, "typ" | "iss" | "iat" | "exp">;

export const ACCESS_TOKEN_TTL_SECONDS = env.JWT_ACCESS_TTL_MINUTES * 60;

export function signAccessToken(input: AccessTokenInput): string {
  return jwt.sign({ ...input, typ: "access" }, env.JWT_ACCESS_SECRET, {
    expiresIn: ACCESS_TOKEN_TTL_SECONDS,
    issuer: env.JWT_ISSUER,
    algorithm: "HS256",
  });
}

export function verifyAccessToken(token: string): AccessTokenPayload {
  const decoded = jwt.verify(token, env.JWT_ACCESS_SECRET, {
    issuer: env.JWT_ISSUER,
    algorithms: ["HS256"],
  });
  if (typeof decoded === "string" || decoded.typ !== "access") {
    throw new Error("Invalid token type");
  }
  return decoded as AccessTokenPayload;
}

export const REFRESH_COOKIE_NAME = "iv_refresh";
export const REFRESH_COOKIE_PATH = "/api/v1/auth";

export function refreshCookieOptions(maxAgeMs?: number) {
  return {
    httpOnly: true,
    secure: env.COOKIE_SECURE,
    sameSite: "strict" as const,
    domain: env.COOKIE_DOMAIN || undefined,
    path: REFRESH_COOKIE_PATH,
    maxAge: maxAgeMs ?? env.JWT_REFRESH_TTL_DAYS * 24 * 60 * 60 * 1000,
  };
}
