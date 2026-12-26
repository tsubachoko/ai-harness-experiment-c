import { ENTRY_ATTRIBUTE_NAMES, type EntryContent } from "../../domain/entry.ts";
import {
  type Change,
  decodeContent,
  type HistoryRecord,
  type TargetType,
} from "../../domain/history.ts";
import type { Database } from "../database.server.ts";
import type { Page } from "./entries.server.ts";

const COLUMNS = `id, at, actor, target_type AS targetType, target_id AS targetId,
  target_key AS targetKey, previous_key AS previousKey, action, version`;

export type NewHistory = Omit<HistoryRecord, "id"> & { changes: Change[] };

export function appendHistory(db: Database, record: NewHistory): void {
  const { lastInsertRowid } = db
    .prepare(
      `INSERT INTO history (at, actor, target_type, target_id, target_key, previous_key, action, version)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      record.at,
      record.actor,
      record.targetType,
      record.targetId,
      record.targetKey,
      record.previousKey,
      record.action,
      record.version,
    );
  const insertChange = db.prepare(
    "INSERT INTO history_changes (history_id, attribute, before_value, after_value) VALUES (?, ?, ?, ?)",
  );
  for (const { attribute, before, after } of record.changes)
    insertChange.run(lastInsertRowid, attribute, before, after);
}

export function findHistory(db: Database, id: number): HistoryRecord | undefined {
  const row = db.prepare(`SELECT ${COLUMNS} FROM history WHERE id = ?`).get(id);
  return row as HistoryRecord | undefined;
}

export function findLatestHistory(
  db: Database,
  targetType: TargetType,
  targetId: number,
): HistoryRecord | undefined {
  const row = db
    .prepare(
      `SELECT ${COLUMNS} FROM history WHERE target_type = ? AND target_id = ?
       ORDER BY id DESC LIMIT 1`,
    )
    .get(targetType, targetId);
  return row as HistoryRecord | undefined;
}

export function findCreatedAt(db: Database, targetType: TargetType, targetId: number): string {
  const row = db
    .prepare("SELECT at FROM history WHERE target_type = ? AND target_id = ? ORDER BY id LIMIT 1")
    .get(targetType, targetId);
  return String(row?.at);
}

/** その記録で変わった属性の、変更前の値。 */
export function findValueBefore(
  db: Database,
  historyId: number,
  attribute: string,
): string | undefined {
  const row = db
    .prepare(
      "SELECT before_value AS value FROM history_changes WHERE history_id = ? AND attribute = ?",
    )
    .get(historyId, attribute);
  return (row?.value ?? undefined) as string | undefined;
}

export interface ChangePreview extends Change {
  truncated: boolean;
}

/** maxLength を渡すと値を先頭だけ読む。1 件で最大 2 MB になる本文を一覧に載せないため。 */
export function listChanges(db: Database, historyId: number, maxLength = -1): ChangePreview[] {
  const cut = (column: string) =>
    maxLength < 0 ? column : `substr(${column}, 1, ${Math.trunc(maxLength)})`;
  const rows = db
    .prepare(
      `SELECT attribute, ${cut("before_value")} AS before, ${cut("after_value")} AS after,
         max(ifnull(length(before_value), 0), ifnull(length(after_value), 0)) AS longest
       FROM history_changes WHERE history_id = ? ORDER BY rowid`,
    )
    .all(historyId);
  return rows.map((row) => ({
    attribute: String(row.attribute),
    before: row.before as string | null,
    after: row.after as string | null,
    truncated: maxLength >= 0 && Number(row.longest) > maxLength,
  }));
}

export interface HistoryFilter {
  targetType: TargetType | undefined;
  targetId: number | undefined;
  targetKey: string;
  actor: string;
}

export function searchHistory(
  db: Database,
  filter: HistoryFilter,
  page: Page,
): { items: HistoryRecord[]; total: number } {
  const conditions = ["1 = 1"];
  const params: (string | number)[] = [];
  const add = (condition: string, ...values: (string | number)[]) => {
    conditions.push(condition);
    params.push(...values);
  };
  if (filter.targetType !== undefined) add("target_type = ?", filter.targetType);
  if (filter.targetId !== undefined) add("target_id = ?", filter.targetId);
  if (filter.targetKey !== "")
    add("(target_key = ? OR previous_key = ?)", filter.targetKey, filter.targetKey);
  if (filter.actor !== "") add("actor = ?", filter.actor);
  const where = conditions.join(" AND ");
  const rows = db
    .prepare(`SELECT ${COLUMNS} FROM history WHERE ${where} ORDER BY id DESC LIMIT ? OFFSET ?`)
    .all(...params, page.limit, page.offset);
  const count = db.prepare(`SELECT count(*) AS n FROM history WHERE ${where}`).get(...params);
  return { items: rows as unknown as HistoryRecord[], total: Number(count?.n) };
}

export function listActors(db: Database): string[] {
  const rows = db.prepare("SELECT DISTINCT actor FROM history ORDER BY actor").all();
  return rows.map((row) => String(row.actor));
}

/**
 * 指定した履歴の時点でのエントリの内容。属性ごとに、その時点までの最後の値を採る。
 * 削除の履歴では、削除直前の内容になる。
 */
export function entryContentAt(db: Database, entryId: number, historyId: number): EntryContent {
  const statement = db.prepare(
    `SELECT c.after_value AS value FROM history h
     JOIN history_changes c ON c.history_id = h.id
     WHERE h.target_type = 'entry' AND h.target_id = ? AND h.id <= ?
       AND c.attribute = ? AND c.after_value IS NOT NULL
     ORDER BY h.id DESC LIMIT 1`,
  );
  const values = new Map<string, string>();
  for (const attribute of ENTRY_ATTRIBUTE_NAMES) {
    const row = statement.get(entryId, historyId, attribute);
    if (row) values.set(attribute, String(row.value));
  }
  return decodeContent(values);
}
