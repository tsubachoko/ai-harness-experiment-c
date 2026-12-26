import { replayEntry } from "../../domain/history.ts";
import type { Database } from "../database.server.ts";
import { findEntry, findPublishedEntry } from "../repositories/entries.server.ts";
import { listChanges, searchHistory } from "../repositories/history.server.ts";

const ALL = { limit: -1, offset: 0 };
const NO_FILTER = { targetType: undefined, targetId: undefined, targetKey: "", actor: "" };

function differingKeys(actual: object, expected: object = {}): string[] {
  const values: Record<string, unknown> = { ...expected };
  return Object.entries(actual)
    .filter(([key, value]) => values[key] !== value)
    .map(([key]) => key);
}

function checkEntry(db: Database, id: number): string[] {
  const { items } = searchHistory(db, { ...NO_FILTER, targetType: "entry", targetId: id }, ALL);
  const records = items
    .reverse()
    .map((record) => ({ ...record, changes: listChanges(db, record.id) }));
  try {
    const replayed = replayEntry(records);
    const current = findEntry(db, id);
    if (!replayed || !current)
      return !replayed === !current ? [] : [`エントリ ${id}: 削除状態が履歴と一致しません`];
    const { state, publication, ...meta } = replayed;
    const differences = [
      ...differingKeys(current, { ...state, ...meta, id }),
      ...differingKeys(publication ?? {}, findPublishedEntry(db, current.slug)).map(
        (key) => `配信する ${key}`,
      ),
    ];
    if (!publication && findPublishedEntry(db, current.slug)) differences.push("公開の有無");
    return differences.map((key) => `エントリ ${id}: ${key} が履歴の適用結果と一致しません`);
  } catch (error) {
    return [`エントリ ${id}: ${error instanceof Error ? error.message : error}`];
  }
}

function checkUsers(db: Database): string[] {
  const problems: string[] = [];
  const admins = db
    .prepare("SELECT count(*) AS n FROM users WHERE role = 'admin' AND active = 1")
    .get();
  if (Number(admins?.n) === 0) problems.push("有効な admin がいません");
  const latest = db.prepare(
    `SELECT c.after_value AS value FROM history h JOIN history_changes c ON c.history_id = h.id
     WHERE h.target_type = 'user' AND h.target_id = ? AND c.attribute = ? ORDER BY h.id DESC LIMIT 1`,
  );
  for (const user of db.prepare("SELECT id, username, role, active FROM users").all()) {
    const id = Number(user.id);
    const active = user.active === 1 ? "true" : "false";
    if (latest.get(id, "role")?.value !== user.role || latest.get(id, "active")?.value !== active)
      problems.push(`ユーザー ${user.username}: 履歴の適用結果と一致しません`);
  }
  return problems;
}

/** 保存データが不変条件（DI-2, DI-4, DI-5 と SQLite 自体の整合性）を満たすか調べる。 */
export function findIntegrityProblems(db: Database): string[] {
  const problems: string[] = [];
  const physical = db.prepare("PRAGMA integrity_check").get()?.integrity_check;
  if (physical !== "ok") problems.push(`SQLite: ${physical}`);
  const ids = db
    .prepare(
      "SELECT target_id AS id FROM history WHERE target_type = 'entry' UNION SELECT id FROM entries",
    )
    .all();
  for (const { id } of ids) problems.push(...checkEntry(db, Number(id)));
  return [...problems, ...checkUsers(db)];
}
