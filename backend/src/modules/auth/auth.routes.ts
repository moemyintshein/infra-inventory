import { Router } from "express";
import { changePasswordSchema, loginSchema } from "@infravault/shared";
import { asyncHandler } from "../../middleware/error-handler";
import { validate } from "../../middleware/validate";
import { requireAuth } from "../../middleware/auth";
import { loginRateLimit } from "../../middleware/rate-limit";
import { sendData, sendNoContent } from "../../lib/http";
import { REFRESH_COOKIE_NAME } from "../../lib/tokens";
import type { Request, Response } from "express";
import {
  changePassword,
  clearRefreshCookie,
  completeAuthenticationEnrollment,
  currentUser,
  login,
  logout,
  logoutAll,
  rotateRefreshToken,
  setRefreshCookie,
  startAuthenticationEnrollment,
  updateProfile,
  verifyMfaChallenge,
} from "./auth.service";
import {
  activateOtp,
  disableOtp,
  regenerateRecoveryCodes,
  startOtpSetup,
} from "./otp.service";
import { UnauthorizedError } from "../../lib/errors";
import { z } from "zod";

export const authRouter = Router();

authRouter.post(
  "/login",
  validate(loginSchema),
  loginRateLimit(),
  asyncHandler(async (req: Request, res: Response) => {
    const result = await login(req.validatedBody as { email: string; password: string }, req);
    if ("mfaRequired" in result) {
      sendData(res, result);
      return;
    }
    setRefreshCookie(res, result.refreshToken, result.refreshMaxAgeMs);
    sendData(res, {
      user: result.user,
      accessToken: result.accessToken,
      expiresIn: result.expiresIn,
      idleTimeoutMinutes: result.idleTimeoutMinutes,
    });
  }),
);

const challengeSchema = z.object({
  challengeToken: z.string().trim().min(1).max(500),
  code: z.string().trim().min(1).max(50),
});

authRouter.post(
  "/mfa/verify",
  validate(challengeSchema),
  loginRateLimit(),
  asyncHandler(async (req: Request, res: Response) => {
    const body = req.validatedBody as { challengeToken: string; code: string };
    const result = await verifyMfaChallenge(body.challengeToken, body.code, req);
    setRefreshCookie(res, result.refreshToken, result.refreshMaxAgeMs);
    sendData(res, {
      user: result.user,
      accessToken: result.accessToken,
      expiresIn: result.expiresIn,
      idleTimeoutMinutes: result.idleTimeoutMinutes,
    });
  }),
);

authRouter.post(
  "/mfa/recovery",
  validate(challengeSchema),
  loginRateLimit(),
  asyncHandler(async (req: Request, res: Response) => {
    const body = req.validatedBody as { challengeToken: string; code: string };
    const result = await verifyMfaChallenge(body.challengeToken, body.code, req, true);
    setRefreshCookie(res, result.refreshToken, result.refreshMaxAgeMs);
    sendData(res, {
      user: result.user,
      accessToken: result.accessToken,
      expiresIn: result.expiresIn,
      idleTimeoutMinutes: result.idleTimeoutMinutes,
    });
  }),
);

authRouter.post(
  "/mfa/setup",
  validate(z.object({ challengeToken: z.string().trim().min(1).max(500) })),
  asyncHandler(async (req: Request, res: Response) => {
    const body = req.validatedBody as { challengeToken: string };
    sendData(res, await startAuthenticationEnrollment(body.challengeToken));
  }),
);

authRouter.post(
  "/mfa/activate",
  validate(challengeSchema),
  loginRateLimit(),
  asyncHandler(async (req: Request, res: Response) => {
    const body = req.validatedBody as { challengeToken: string; code: string };
    const result = await completeAuthenticationEnrollment(body.challengeToken, body.code, req);
    setRefreshCookie(res, result.refreshToken, result.refreshMaxAgeMs);
    sendData(res, {
      user: result.user,
      accessToken: result.accessToken,
      expiresIn: result.expiresIn,
      idleTimeoutMinutes: result.idleTimeoutMinutes,
      recoveryCodes: result.recoveryCodes,
    });
  }),
);

authRouter.post(
  "/otp/setup",
  requireAuth,
  asyncHandler(async (req: Request, res: Response) => {
    sendData(res, await startOtpSetup(req.user!.id));
  }),
);

authRouter.post(
  "/otp/activate",
  requireAuth,
  validate(z.object({ code: z.string().trim().min(6).max(20) })),
  asyncHandler(async (req: Request, res: Response) => {
    const body = req.validatedBody as { code: string };
    sendData(res, await activateOtp(req.user!.id, body.code));
  }),
);

authRouter.post(
  "/otp/disable",
  requireAuth,
  validate(z.object({ code: z.string().trim().min(6).max(50) })),
  asyncHandler(async (req: Request, res: Response) => {
    const body = req.validatedBody as { code: string };
    await disableOtp(req.user!.id, body.code);
    sendNoContent(res);
  }),
);

authRouter.post(
  "/otp/recovery-codes",
  requireAuth,
  validate(z.object({ code: z.string().trim().min(6).max(50) })),
  asyncHandler(async (req: Request, res: Response) => {
    const body = req.validatedBody as { code: string };
    sendData(res, { recoveryCodes: await regenerateRecoveryCodes(req.user!.id, body.code) });
  }),
);

authRouter.post(
  "/refresh",
  asyncHandler(async (req: Request, res: Response) => {
    const token: unknown = req.cookies?.[REFRESH_COOKIE_NAME];
    if (typeof token !== "string" || token.length === 0) {
      throw new UnauthorizedError("No active session");
    }
    const result = await rotateRefreshToken(token, req);
    setRefreshCookie(res, result.refreshToken, result.refreshMaxAgeMs);
    sendData(res, {
      user: result.user,
      accessToken: result.accessToken,
      expiresIn: result.expiresIn,
      idleTimeoutMinutes: result.idleTimeoutMinutes,
    });
  }),
);

authRouter.post(
  "/logout",
  asyncHandler(async (req: Request, res: Response) => {
    const token: unknown = req.cookies?.[REFRESH_COOKIE_NAME];
    await logout(typeof token === "string" ? token : undefined, req);
    clearRefreshCookie(res);
    sendNoContent(res);
  }),
);

authRouter.post(
  "/logout-all",
  requireAuth,
  asyncHandler(async (req: Request, res: Response) => {
    await logoutAll(req.user!.id, req.user!.email, req);
    clearRefreshCookie(res);
    sendNoContent(res);
  }),
);

authRouter.get(
  "/me",
  requireAuth,
  asyncHandler(async (req: Request, res: Response) => {
    const user = await currentUser(req.user!.id);
    req.user!.firstName = user.firstName;
    req.user!.lastName = user.lastName;
    sendData(res, user);
  }),
);

authRouter.patch(
  "/me",
  requireAuth,
  validate(
    z.object({
      firstName: z.string().trim().min(1).max(100).optional(),
      lastName: z.string().trim().min(1).max(100).optional(),
    }),
  ),
  asyncHandler(async (req: Request, res: Response) => {
    const user = await updateProfile(req.user!.id, req.validatedBody as { firstName?: string; lastName?: string }, req);
    sendData(res, user);
  }),
);

authRouter.post(
  "/change-password",
  requireAuth,
  validate(changePasswordSchema),
  asyncHandler(async (req: Request, res: Response) => {
    await changePassword(req.validatedBody as never, req.user!.id, req);
    clearRefreshCookie(res);
    sendNoContent(res);
  }),
);
