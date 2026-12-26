import { randomBytes, scrypt, scryptSync, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

const KEY_LENGTH = 32;
const derive = promisify<string, Buffer, number, Buffer>(scrypt);

function encode(salt: Buffer, key: Buffer): string {
  return `${salt.toString("hex")}:${key.toString("hex")}`;
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  return encode(salt, await derive(password, salt, KEY_LENGTH));
}

/** 起動時の初期登録（同期トランザクション内）専用。 */
export function hashPasswordSync(password: string): string {
  const salt = randomBytes(16);
  return encode(salt, scryptSync(password, salt, KEY_LENGTH));
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  const [salt = "", key = ""] = hash.split(":");
  const actual = await derive(password, Buffer.from(salt, "hex"), KEY_LENGTH);
  return timingSafeEqual(actual, Buffer.from(key, "hex"));
}
