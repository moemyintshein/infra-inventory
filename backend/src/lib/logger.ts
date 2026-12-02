import pino from "pino";
import { env, isProduction, isTest } from "../config/env";

export const logger = pino({
  level: isTest ? "silent" : env.LOG_LEVEL,
  base: { service: "infravault-api" },
  redact: {
    paths: [
      "req.headers.authorization",
      "req.headers.cookie",
      "res.headers['set-cookie']",
      "password",
      "currentPassword",
      "newPassword",
      "confirmPassword",
      "secret",
      "token",
      "encryptedSecret",
      "credential",
      "*.password",
      "*.secret",
      "*.token",
    ],
    censor: "[redacted]",
  },
  transport: !isProduction && !isTest ? { target: "pino-pretty", options: { colorize: true, translateTime: "SYS:HH:MM:ss" } } : undefined,
});
