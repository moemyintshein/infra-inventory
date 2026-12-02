import { PrismaClient } from "@prisma/client";
import { env, isProduction, isTest } from "../config/env";

// BigInt values (byte capacities) are serialised as strings so JSON responses
// never throw and never lose precision on very large arrays.
declare global {
  var __infravaultBigIntJson: boolean | undefined;
}

if (!globalThis.__infravaultBigIntJson) {
  (BigInt.prototype as any).toJSON = function toJSON(this: bigint) {
    return this.toString();
  };
  globalThis.__infravaultBigIntJson = true;
}

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: isTest ? [] : isProduction ? ["warn", "error"] : ["warn", "error"],
    datasources: { db: { url: env.DATABASE_URL } },
  });

if (!isProduction) {
  globalForPrisma.prisma = prisma;
}

export type Db = PrismaClient;
export type Tx = Parameters<Parameters<PrismaClient["$transaction"]>[0]>[0];
