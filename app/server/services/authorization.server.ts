import { DomainError } from "../../domain/errors.ts";
import { can, type Permission } from "../../domain/roles.ts";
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
