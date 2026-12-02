import bcrypt from "bcryptjs";

const SALT_ROUNDS = 12;

export function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, SALT_ROUNDS);
}

export function verifyPassword(plain: string, hash: string): Promise<boolean> {
  return bcrypt.compare(plain, hash);
}

let timingHash: string | null = null;

/** Burns the same bcrypt work as a real check so unknown emails do not answer faster. */
export async function fakeVerifyPassword(plain: string): Promise<void> {
  if (!timingHash) timingHash = await bcrypt.hash("wine-stewart-timing-dummy", SALT_ROUNDS);
  await bcrypt.compare(plain, timingHash);
}
