import { DomainError } from "../../domain/errors.ts";
import type { RawFields } from "../../domain/fields.ts";
import type { Change, HistoryAction } from "../../domain/history.ts";
import {
  type NewUser,
  parseNewUser,
  parseUserChange,
  type User,
  type UserChange,
} from "../../domain/user.ts";
import { FIXED_USERS, SYSTEM_ACTOR } from "../config.server.ts";
import { type Database, transaction } from "../database.server.ts";
import { appendHistory } from "../repositories/history.server.ts";
import { deleteUserSessions } from "../repositories/sessions.server.ts";
import {
  countOtherActiveAdmins,
  findUser,
  findUserIdByName,
  insertUser,
  listUserRows,
  updatePasswordHash,
  updateUserRow,
} from "../repositories/users.server.ts";
import { authorize } from "./authorization.server.ts";
import { hashPassword, hashPasswordSync } from "./password.server.ts";

export function listUsers(db: Database, actorId: number): User[] {
  authorize(db, actorId, "user:manage");
  return listUserRows(db);
}

export function getUser(db: Database, actorId: number, id: number): User {
  authorize(db, actorId, "user:manage");
  const user = findUser(db, id);
  if (!user) throw new DomainError("not_found", "ユーザーが見つかりません。");
  return user;
}

function addUser(db: Database, actor: string, input: NewUser, passwordHash: string): User {
  const now = new Date().toISOString();
  const { username, role, active } = input;
  const user = { username, role, active, version: 1, createdAt: now };
  const id = insertUser(db, user, passwordHash);
  appendHistory(db, {
    at: now,
    actor,
    targetType: "user",
    targetId: id,
    targetKey: username,
    previousKey: null,
    action: "create",
    version: null,
    changes: [
      { attribute: "role", before: null, after: role },
      { attribute: "active", before: null, after: String(active) },
    ],
  });
  return { ...user, id };
}

export function seedFixedUsers(db: Database): void {
  for (const user of FIXED_USERS) addUser(db, SYSTEM_ACTOR, user, hashPasswordSync(user.password));
}

export async function createUser(db: Database, actorId: number, raw: RawFields): Promise<User> {
  authorize(db, actorId, "user:manage");
  const isTaken = (username: string) => findUserIdByName(db, username) !== undefined;
  const input = parseNewUser(raw, isTaken);
  const passwordHash = await hashPassword(input.password);
  // ハッシュ計算を待つ間に状況が変わりうるため、トランザクション内で確かめ直す。
  return transaction(db, () => {
    const actor = authorize(db, actorId, "user:manage");
    parseNewUser(raw, isTaken);
    return addUser(db, actor.username, input, passwordHash);
  });
}

function assertAdminRemains(db: Database, actor: User, current: User, change: UserChange): void {
  const losesRole = change.role !== current.role;
  const losesActive = current.active && !change.active;
  const wasAdmin = current.role === "admin" && current.active;
  const staysAdmin = change.role === "admin" && change.active;
  const fieldErrors = {
    ...(losesRole && { role: "変更できません" }),
    ...(losesActive && { active: "無効にできません" }),
  };
  if (wasAdmin && !staysAdmin && countOtherActiveAdmins(db, current.id) === 0)
    throw new DomainError(
      "conflict",
      "有効な admin が 0 人になるため、最後の有効な admin のロール変更・無効化はできません。",
      fieldErrors,
    );
  if (actor.id === current.id && (losesRole || losesActive))
    throw new DomainError(
      "conflict",
      "自分自身のロール変更と無効化はできません。別の admin に依頼してください。",
      fieldErrors,
    );
}

function describeUserChange(current: User, change: UserChange) {
  const events: { action: HistoryAction; changes: Change[] }[] = [];
  if (change.role !== current.role)
    events.push({
      action: "role_change",
      changes: [{ attribute: "role", before: current.role, after: change.role }],
    });
  if (change.active !== current.active)
    events.push({
      action: change.active ? "activate" : "deactivate",
      changes: [
        { attribute: "active", before: String(current.active), after: String(change.active) },
      ],
    });
  if (change.password !== undefined) events.push({ action: "password_change", changes: [] });
  return events;
}

/** ロール・有効/無効・パスワードをまとめて変更し、変わったものを 1 件ずつ履歴に残す。 */
export async function updateUser(
  db: Database,
  actorId: number,
  id: number,
  raw: RawFields,
  keepSession?: string,
): Promise<{ user: User; changed: boolean }> {
  const change = parseUserChange(raw, getUser(db, actorId, id).username);
  const passwordHash = change.password && (await hashPassword(change.password));

  return transaction(db, () => {
    const actor = authorize(db, actorId, "user:manage");
    const current = getUser(db, actorId, id);
    if (current.version !== change.version)
      throw new DomainError(
        "conflict",
        "競合: 他の admin が先にこのユーザーを変更したため保存していません。画面を読み込み直してください。",
      );
    assertAdminRemains(db, actor, current, change);
    const events = describeUserChange(current, change);
    if (events.length === 0) return { user: current, changed: false };

    const { role, active } = change;
    const user = { ...current, role, active, version: current.version + 1 };
    updateUserRow(db, user);
    if (passwordHash) updatePasswordHash(db, id, passwordHash);
    if (!active || passwordHash) deleteUserSessions(db, id, active ? keepSession : undefined);
    const at = new Date().toISOString();
    for (const event of events)
      appendHistory(db, {
        ...event,
        at,
        actor: actor.username,
        targetType: "user",
        targetId: id,
        targetKey: current.username,
        previousKey: null,
        version: null,
      });
    return { user, changed: true };
  });
}
