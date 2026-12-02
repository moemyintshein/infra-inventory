import { describe, expect, it } from "vitest";
import { hashPassword, needsRehash, verifyPassword } from "../../src/lib/password";

describe("password hashing", () => {
  it("hashes with argon2id and verifies", async () => {
    const hash = await hashPassword("CorrectHorse!2026");
    expect(hash.startsWith("$argon2id$")).toBe(true);
    await expect(verifyPassword(hash, "CorrectHorse!2026")).resolves.toBe(true);
    await expect(verifyPassword(hash, "wrong-password")).resolves.toBe(false);
  });

  it("does not report a rehash for current parameters", async () => {
    const hash = await hashPassword("AnotherStrong!2026");
    expect(needsRehash(hash)).toBe(false);
  });
});
