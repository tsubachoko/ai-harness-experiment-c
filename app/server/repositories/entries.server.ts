import type { Entry, EntryContent, EntrySummary, PublicEntry } from "../../domain/entry.ts";
import type { Database } from "../database.server.ts";

const SUMMARY_COLUMNS =
  "id, name, slug, published, version, updated_at AS updatedAt, updated_by AS updatedBy";
const COLUMNS = `${SUMMARY_COLUMNS}, description, body, output_format AS outputFormat,
  output_envelope AS outputEnvelope, created_at AS createdAt`;

/** 同じミリ秒に更新されたものの前後は、履歴の番号で決める。 */
const LAST_CHANGE = `(SELECT max(h.id) FROM history h
  WHERE h.target_type = 'entry' AND h.target_id = entries.id)`;

type Row = Record<string, unknown>;

function toEntry(row: Row | undefined): Entry | undefined {
  if (!row) return undefined;
  return {
    ...row,
    published: row.published === 1,
    outputEnvelope: row.outputEnvelope === 1,
  } as Entry;
}

export function findEntry(db: Database, id: number): Entry | undefined {
  return toEntry(db.prepare(`SELECT ${COLUMNS} FROM entries WHERE id = ?`).get(id));
}

export function findPublishedEntry(db: Database, slug: string): PublicEntry | undefined {
  return toEntry(
    db.prepare(`SELECT ${COLUMNS} FROM entries WHERE slug = ? AND published = 1`).get(slug),
  );
}

export function findEntryIdBySlug(db: Database, slug: string): number | undefined {
  return db.prepare("SELECT id FROM entries WHERE slug = ?").get(slug)?.id as number | undefined;
}

export interface EntryFilter {
  query: string;
  published: boolean | undefined;
}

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
  if (filter.published !== undefined) {
    conditions.push("published = ?");
    params.push(filter.published ? 1 : 0);
  }
  const where = conditions.join(" AND ");
  const rows = db
    .prepare(
      `SELECT ${SUMMARY_COLUMNS} FROM entries WHERE ${where}
       ORDER BY updated_at DESC, ${LAST_CHANGE} DESC LIMIT ? OFFSET ?`,
    )
    .all(...params, page.limit, page.offset);
  const count = db.prepare(`SELECT count(*) AS n FROM entries WHERE ${where}`).get(...params);
  return {
    items: rows.map((row) => ({ ...row, published: row.published === 1 }) as EntrySummary),
    total: Number(count?.n),
  };
}

function contentParams(content: EntryContent) {
  return {
    name: content.name,
    slug: content.slug,
    description: content.description,
    body: content.body,
    published: content.published ? 1 : 0,
    outputFormat: content.outputFormat,
    outputEnvelope: content.outputEnvelope ? 1 : 0,
  };
}

export type StoredEntry = Omit<Entry, "id"> & { id?: number };

/** id を渡すと、その id で挿入する（削除済みエントリの復元）。 */
export function insertEntry(db: Database, entry: StoredEntry): number {
  const result = db
    .prepare(
      `INSERT INTO entries (id, name, slug, description, body, published, output_format,
         output_envelope, version, created_at, updated_at, updated_by)
       VALUES (:id, :name, :slug, :description, :body, :published, :outputFormat,
         :outputEnvelope, :version, :createdAt, :updatedAt, :updatedBy)`,
    )
    .run({
      ...contentParams(entry),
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
       published = :published, output_format = :outputFormat, output_envelope = :outputEnvelope,
       version = :version, updated_at = :updatedAt, updated_by = :updatedBy
     WHERE id = :id`,
  ).run({
    ...contentParams(entry),
    id: entry.id,
    version: entry.version,
    updatedAt: entry.updatedAt,
    updatedBy: entry.updatedBy,
  });
}

export function deleteEntryRow(db: Database, id: number): void {
  db.prepare("DELETE FROM entries WHERE id = ?").run(id);
}
