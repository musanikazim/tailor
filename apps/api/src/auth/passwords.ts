import { randomInt } from 'node:crypto';
import { hash, verify } from 'argon2';

/** Argon2id hash of a password (TSD "Sign-in"). */
export function hashPassword(password: string): Promise<string> {
  return hash(password, { type: 2 /* argon2id */ });
}

export function verifyPassword(passwordHash: string, password: string): Promise<boolean> {
  return verify(passwordHash, password);
}

// A real hash of a random value. Checking against it when the user does not
// exist makes a wrong username take as long as a wrong password.
let dummyHash: Promise<string> | undefined;
export async function verifyAgainstDummy(password: string): Promise<false> {
  dummyHash ??= hashPassword(String(Math.random()));
  await verify(await dummyHash, password);
  return false;
}

// No 0/O or 1/l/I, so a password read over the phone is not mistaken.
const ALPHABET = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** A one-time temporary password. The user must change it at the next sign-in (ACC-3). */
export function temporaryPassword(length = 12): string {
  let result = '';
  for (let i = 0; i < length; i++) result += ALPHABET[randomInt(ALPHABET.length)];
  return result;
}
