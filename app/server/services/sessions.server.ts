import { createHash, randomBytes } from "node:crypto";
import { DomainError } from "../../domain/errors.ts";
import type { User } from "../../domain/user.ts";
import { SESSION_LIFETIME_SECONDS } from "../config.server.ts";
import { type Database, transaction } from "../database.server.ts";
import {
  deleteExpiredSessions,
  deleteSession,
  findSessionUserId,
  insertSession,
} from "../repositories/sessions.server.ts";
import { findPasswordHash, findUser, findUserIdByName } from "../repositories/users.server.ts";
import { hashPassword, verifyPassword } from "./password.server.ts";

/** データファイルが読まれてもセッションを乗っ取れないよう、トークンはハッシュで保存する。 */
export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** 存在しないユーザー名でも同じ計算量をかけ、応答時間から存在を推測させない。 */
const decoyHash = hashPassword(randomBytes(16).toString("hex"));

export async function login(db: Database, username: string, password: string): Promise<string> {
  const id = findUserIdByName(db, username);
  const hash = id === undefined ? undefined : findPasswordHash(db, id);
  const matches = await verifyPassword(password, hash ?? (await decoyHash));
  if (id === undefined || hash === undefined || !matches)
    throw new DomainError("validation", "ユーザー名またはパスワードが正しくありません。");

  return transaction(db, () => {
    if (!findUser(db, id)?.active)
      throw new DomainError("forbidden", "このユーザーは無効化されているためログインできません。");
    const now = Date.now();
    deleteExpiredSessions(db, new Date(now).toISOString());
    const token = randomBytes(32).toString("base64url");
    insertSession(db, {
      tokenHash: hashToken(token),
      userId: id,
      expiresAt: new Date(now + SESSION_LIFETIME_SECONDS * 1000).toISOString(),
    });
    return token;
  });
}

export function logout(db: Database, token: string): void {
  deleteSession(db, hashToken(token));
}

/** 有効なセッションの利用者。ロールと有効状態は毎回データベースから読む（F-AUTH-6）。 */
export function findSessionUser(db: Database, token: string): User | undefined {
  const userId = findSessionUserId(db, hashToken(token), new Date().toISOString());
  const user = userId === undefined ? undefined : findUser(db, userId);
  return user?.active ? user : undefined;
}
