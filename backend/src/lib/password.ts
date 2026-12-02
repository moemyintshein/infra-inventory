import { hash, verify, needsRehash as argon2NeedsRehash } from "argon2";

// OWASP-recommended Argon2id parameters (19 MiB, 2 iterations, 1 lane).
// Argon2id is the library default algorithm.
const OPTIONS = {
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
};

export async function hashPassword(password: string): Promise<string> {
  return hash(password, OPTIONS);
}

export async function verifyPassword(hashValue: string, password: string): Promise<boolean> {
  try {
    return await verify(hashValue, password);
  } catch {
    return false;
  }
}

export function needsRehash(hashValue: string): boolean {
  try {
    return argon2NeedsRehash(hashValue, OPTIONS);
  } catch {
    return true;
  }
}
