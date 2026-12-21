import { hash, verify } from '@node-rs/argon2';

// OWASP-recommended argon2id parameters.
const OPTIONS = { memoryCost: 19456, timeCost: 2, parallelism: 1 } as const;

export const hashPassword = (password: string) => hash(password, OPTIONS);

let dummy: Promise<string> | null = null;
/** Hash of a throwaway secret, verified against when the account doesn't exist so timing doesn't leak it. */
export function dummyHash() {
  dummy ??= hash('timing-equaliser-not-a-password', OPTIONS);
  return dummy;
}

export async function verifyPassword(passwordHash: string | null, password: string): Promise<boolean> {
  try {
    return await verify(passwordHash ?? (await dummyHash()), password) && passwordHash !== null;
  } catch {
    return false;
  }
}
