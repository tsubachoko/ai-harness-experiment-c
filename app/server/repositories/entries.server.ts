import type {
  Entry,
  EntryState,
  EntrySummary,
  PublicEntry,
  PublicState,
} from "../../domain/entry.ts";
import { CONTENT_ACTIONS } from "../../domain/history.ts";
import type { Database } from "../database.server.ts";

const SUMMARY_COLUMNS = `id, name, slug, published_version AS publishedVersion, owner, version,
  updated_at AS updatedAt, updated_by AS updatedBy`;
const COLUMNS = `${SUMMARY_COLUMNS}, description, body, output_format AS outputFormat,
  output_envelope AS outputEnvelope, created_at AS createdAt`;

/** 内容を保存した履歴の条件。公開や担当者の変更は、内容も更新日時も変えない。 */
const SAVES_CONTENT = `action IN (${CONTENT_ACTIONS.map((action) => `'${action}'`).join(", ")})`;

/** 同じミリ秒に更新されたものの前後は、内容を保存した履歴の番号で決める。 */
const LAST_SAVE = `(SELECT h.id FROM history h
  WHERE h.target_type = 'entry' AND h.target_id = entries.id AND h.${SAVES_CONTENT}
  ORDER BY h.id DESC LIMIT 1)`;

type Row = Record<string, unknown>;

function withEnvelope<T>(row: Row | undefined): T | undefined {
  return row && ({ ...row, outputEnvelope: row.outputEnvelope === 1 } as T);
}

export function findEntry(db: Database, id: number): Entry | undefined {
  return withEnvelope(db.prepare(`SELECT ${COLUMNS} FROM entries WHERE id = ?`).get(id));
}

/**
 * 公開版を返す（F-PUB-3）。公開版の本文は複製せず、追記専用の履歴から
 * 「公開版を保存した記録」までの最後の本文を引く。複製がないので、ずれることもない。
 */
const PUBLISHED_ENTRY = `
  SELECT e.slug, e.output_format AS outputFormat, e.output_envelope AS outputEnvelope,
    saved.version, saved.at AS updatedAt,
    (SELECT c.after_value FROM history h JOIN history_changes c ON c.history_id = h.id
     WHERE h.target_type = 'entry' AND h.target_id = e.id AND h.id <= saved.id
       AND c.attribute = 'body' AND c.after_value IS NOT NULL
     ORDER BY h.id DESC LIMIT 1) AS body
  FROM entries e JOIN history saved
    ON saved.target_type = 'entry' AND saved.target_id = e.id
      AND saved.version = e.published_version
      AND saved.${SAVES_CONTENT}
  WHERE e.slug = ?`;

export function findPublishedEntry(db: Database, slug: string): PublicEntry | undefined {
  return withEnvelope(db.prepare(PUBLISHED_ENTRY).get(slug));
}

export function findEntryIdBySlug(db: Database, slug: string): number | undefined {
  return db.prepare("SELECT id FROM entries WHERE slug = ?").get(slug)?.id as number | undefined;
}

export function findEntryOwner(db: Database, id: number): string | undefined {
  return db.prepare("SELECT owner FROM entries WHERE id = ?").get(id)?.owner as string | undefined;
}

export interface EntryFilter {
  query: string;
  state: PublicState | undefined;
  /** 担当者のユーザー名。 */
  owner: string | undefined;
}

const STATE_CONDITIONS: Record<PublicState, string> = {
  unpublished: "published_version IS NULL",
  published: "published_version = version",
  stale: "published_version < version",
};

export interface Page {
  limit: number;
  offset: number;
}

/** 条件に合うエントリを更新日時の新しい順で返す。query は全件走査になる（PF-4）。 */
export function searchEntries(
  db: Database,
  filter: EntryFilter,
  page: Page,
): { items: EntrySummary[]; total: number } {
  const conditions = ["1 = 1"];
  const params: (string | number)[] = [];
  if (filter.query !== "") {
    conditions.push("(contains_ignoring_case(name, ?) OR contains_ignoring_case(slug, ?))");
    params.push(filter.query, filter.query);
  }
  if (filter.state !== undefined) conditions.push(STATE_CONDITIONS[filter.state]);
  if (filter.owner !== undefined) {
    conditions.push("owner = ?");
    params.push(filter.owner);
  }
  const where = conditions.join(" AND ");
  const rows = db
    .prepare(
      `SELECT ${SUMMARY_COLUMNS} FROM entries WHERE ${where}
       ORDER BY updated_at DESC, ${LAST_SAVE} DESC LIMIT ? OFFSET ?`,
    )
    .all(...params, page.limit, page.offset);
  const count = db.prepare(`SELECT count(*) AS n FROM entries WHERE ${where}`).get(...params);
  return { items: rows as unknown as EntrySummary[], total: Number(count?.n) };
}

function stateParams(state: EntryState) {
  return {
    name: state.name,
    slug: state.slug,
    description: state.description,
    body: state.body,
    outputFormat: state.outputFormat,
    outputEnvelope: state.outputEnvelope ? 1 : 0,
    publishedVersion: state.publishedVersion,
    owner: state.owner,
  };
}

export type StoredEntry = Omit<Entry, "id"> & { id?: number };

/** id を渡すと、その id で挿入する（削除済みエントリの復元）。 */
export function insertEntry(db: Database, entry: StoredEntry): number {
  const result = db
    .prepare(
      `INSERT INTO entries (id, name, slug, description, body, published_version, owner, output_format,
         output_envelope, version, created_at, updated_at, updated_by)
       VALUES (:id, :name, :slug, :description, :body, :publishedVersion, :owner, :outputFormat,
         :outputEnvelope, :version, :createdAt, :updatedAt, :updatedBy)`,
    )
    .run({
      ...stateParams(entry),
      id: entry.id ?? null,
      version: entry.version,
      createdAt: entry.createdAt,
      updatedAt: entry.updatedAt,
      updatedBy: entry.updatedBy,
    });
  return Number(result.lastInsertRowid);
}

export function updateEntryRow(db: Database, entry: Entry): void {
  db.prepare(
    `UPDATE entries SET name = :name, slug = :slug, description = :description, body = :body,
       published_version = :publishedVersion, owner = :owner, output_format = :outputFormat, output_envelope = :outputEnvelope,
       version = :version, updated_at = :updatedAt, updated_by = :updatedBy
     WHERE id = :id`,
  ).run({
    ...stateParams(entry),
    id: entry.id,
    version: entry.version,
    updatedAt: entry.updatedAt,
    updatedBy: entry.updatedBy,
  });
}

export function deleteEntryRow(db: Database, id: number): void {
  db.prepare("DELETE FROM entries WHERE id = ?").run(id);
}
