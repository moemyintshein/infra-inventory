import type { NextFunction, Request, Response } from "express";
import { ForbiddenError, UnauthorizedError } from "../lib/errors";
import { verifyAccessToken } from "../lib/tokens";
import { isTokenVersionRevoked, touchSessionActivity } from "../lib/redis";
import type { AuthUser } from "../types/express";

function unauthorized(message: string): UnauthorizedError {
  return new UnauthorizedError(message);
}

function bearerToken(req: Request): string | null {
  const header = req.get("authorization");
  if (!header) return null;
  const [scheme, token] = header.split(" ");
  if (!scheme || scheme.toLowerCase() !== "bearer" || !token) return null;
  return token.trim();
}

/** Verifies the access token and attaches the caller to the request. */
export async function requireAuth(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    const token = bearerToken(req);
    if (!token) throw unauthorized("Authentication required");

    const payload = verifyAccessToken(token);
    if (await isTokenVersionRevoked(payload.sub, payload.tokenVersion)) {
      throw unauthorized("Your session has been revoked. Please sign in again.");
    }

    if (payload.sid) await touchSessionActivity(payload.sid);

    req.user = {
      id: payload.sub,
      email: payload.email,
      firstName: "",
      lastName: "",
      roles: payload.roles,
      permissions: payload.permissions,
      tokenVersion: payload.tokenVersion,
      mustChangePassword: payload.mustChangePassword,
    } satisfies AuthUser;

    next();
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      next(error);
      return;
    }
    next(unauthorized("Your session is invalid or has expired"));
  }
}

/** Blocks access until the user has replaced a bootstrap/reset password. */
export function requirePasswordChanged(req: Request, _res: Response, next: NextFunction): void {
  if (!req.user) {
    next(unauthorized("Authentication required"));
    return;
  }
  if (req.user.mustChangePassword) {
    next(new ForbiddenError("You must change your password before continuing", { code: "PASSWORD_CHANGE_REQUIRED" }));
    return;
  }
  next();
}

/** Grants access when the caller holds at least one of the given permissions. */
export function requirePermission(...permissions: string[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(unauthorized("Authentication required"));
      return;
    }
    if (permissions.length === 0) {
      next();
      return;
    }
    const granted = permissions.some((permission) => req.user!.permissions.includes(permission));
    if (!granted) {
      next(
        new ForbiddenError("You do not have permission to perform this action", {
          required: permissions,
        }),
      );
      return;
    }
    next();
  };
}
