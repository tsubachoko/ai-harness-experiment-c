import { DomainError } from "../../domain/errors.ts";
import { can, canChangeEntry, type Permission } from "../../domain/roles.ts";
import type { User } from "../../domain/user.ts";
import type { Database } from "../database.server.ts";
import { findUser } from "../repositories/users.server.ts";

/**
 * 操作者が今も有効で権限を持つことを確かめる。
 * リクエストの認証後に降格・無効化されることがあるため、書き込みと同じトランザクション内で呼ぶ。
 */
export function authorize(db: Database, actorId: number, permission: Permission): User {
  const actor = findUser(db, actorId);
  if (!actor?.active || !can(actor.role, permission))
    throw new DomainError("forbidden", "この操作を行う権限がありません。");
  return actor;
}

/** 担当者が owner であるエントリを変更できることを確かめる（F-OWN-2）。authorize に続けて呼ぶ。 */
export function assertCanChange(actor: User, owner: string): void {
  if (!canChangeEntry(actor, owner))
    throw new DomainError(
      "forbidden",
      `このエントリの担当者は「${owner}」です。変更できるのは担当者本人と admin だけです。`,
    );
}
