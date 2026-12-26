import {
  type Entry,
  type EntryContent,
  type EntrySummary,
  type PublicEntry,
  parseEntryContent,
  readEntryContent,
} from "../../domain/entry.ts";
import { DomainError } from "../../domain/errors.ts";
import { FieldReader, type RawFields } from "../../domain/fields.ts";
import {
  applyRestorable,
  diffEntry,
  type HistoryAction,
  type HistoryRecord,
} from "../../domain/history.ts";
import { type Database, transaction } from "../database.server.ts";
import {
  deleteEntryRow,
  type EntryFilter,
  findEntry,
  findEntryIdBySlug,
  findPublishedEntry,
  insertEntry,
  type Page,
  searchEntries,
  updateEntryRow,
} from "../repositories/entries.server.ts";
import {
  appendHistory,
  entryContentAt,
  findCreatedAt,
  findHistory,
  findLatestHistory,
} from "../repositories/history.server.ts";
import { authorize } from "./authorization.server.ts";

const NOT_FOUND = "エントリが見つかりません。削除された可能性があります。";

export function getEntry(db: Database, id: number): Entry {
  const entry = findEntry(db, id);
  if (!entry) throw new DomainError("not_found", NOT_FOUND);
  return entry;
}

export function entryExists(db: Database, id: number): boolean {
  return findEntry(db, id) !== undefined;
}

export function getPublicEntry(db: Database, slug: string): PublicEntry | undefined {
  return findPublishedEntry(db, slug);
}

export function listEntries(
  db: Database,
  filter: EntryFilter,
  page: Page,
): { items: EntrySummary[]; total: number } {
  return searchEntries(db, filter, page);
}

function record(
  db: Database,
  action: HistoryAction,
  entry: { id: number; version: number; updatedAt: string; updatedBy: string },
  before: EntryContent | null,
  after: EntryContent | null,
): void {
  const slug = (after ?? before)?.slug ?? "";
  appendHistory(db, {
    at: entry.updatedAt,
    actor: entry.updatedBy,
    targetType: "entry",
    targetId: entry.id,
    targetKey: slug,
    previousKey: before && before.slug !== slug ? before.slug : null,
    action,
    version: entry.version,
    changes: diffEntry(before, after),
  });
}

function assertNotStale(current: Entry, loadedVersion: number): void {
  if (current.version === loadedVersion) return;
  throw new DomainError(
    "conflict",
    `競合: 他の利用者（${current.updatedBy}）が先に更新したため保存していません。` +
      `読み込んだのは version ${loadedVersion}、現在は version ${current.version} です。`,
  );
}

export function createEntry(db: Database, actorId: number, raw: RawFields): Entry {
  return transaction(db, () => {
    const actor = authorize(db, actorId, "entry:write");
    const content = parseEntryContent(raw, (slug) => findEntryIdBySlug(db, slug) !== undefined);
    const now = new Date().toISOString();
    const entry = {
      ...content,
      version: 1,
      createdAt: now,
      updatedAt: now,
      updatedBy: actor.username,
    };
    const created = { ...entry, id: insertEntry(db, entry) };
    record(db, "create", created, null, created);
    return created;
  });
}

function saveNextVersion(
  db: Database,
  action: HistoryAction,
  current: Entry,
  content: EntryContent,
  username: string,
): Entry {
  const next = {
    ...current,
    ...content,
    version: current.version + 1,
    updatedAt: new Date().toISOString(),
    updatedBy: username,
  };
  updateEntryRow(db, next);
  record(db, action, next, current, next);
  return next;
}

export function updateEntry(db: Database, actorId: number, id: number, raw: RawFields): Entry {
  return transaction(db, () => {
    const actor = authorize(db, actorId, "entry:write");
    const current = getEntry(db, id);
    const fields = new FieldReader(raw);
    const loadedVersion = fields.revision("version");
    const content = readEntryContent(fields, (slug) => {
      const owner = findEntryIdBySlug(db, slug);
      return owner !== undefined && owner !== id;
    });
    if (!fields.errors.version) assertNotStale(current, loadedVersion);
    fields.throwIfInvalid();
    return saveNextVersion(db, "update", current, content, actor.username);
  });
}

export function deleteEntry(db: Database, actorId: number, id: number, raw: RawFields): Entry {
  return transaction(db, () => {
    const actor = authorize(db, actorId, "entry:write");
    const current = getEntry(db, id);
    const fields = new FieldReader(raw);
    const loadedVersion = fields.revision("version");
    fields.throwIfInvalid();
    assertNotStale(current, loadedVersion);
    deleteEntryRow(db, id);
    const deletion = { ...current, updatedAt: new Date().toISOString(), updatedBy: actor.username };
    record(db, "delete", deletion, current, null);
    return current;
  });
}

/**
 * 履歴 historyId の時点の内容を新しいバージョンとして保存する（F-HIST-4）。
 * raw.latest は画面を読み込んだ時点での、このエントリの最新の履歴番号。
 */
export function restoreEntry(
  db: Database,
  actorId: number,
  historyId: number,
  raw: RawFields,
): Entry {
  return transaction(db, () => {
    const actor = authorize(db, actorId, "entry:write");
    const point = findHistory(db, historyId);
    if (point?.targetType !== "entry")
      throw new DomainError("not_found", "復元できる履歴が見つかりません。");
    const fields = new FieldReader(raw);
    const loadedLatest = fields.revision("latest");
    fields.throwIfInvalid();
    const latest = findLatestHistory(db, "entry", point.targetId);
    if (latest?.id !== loadedLatest)
      throw new DomainError(
        "conflict",
        "競合: 表示後にこのエントリが変更されたため復元していません。最新の履歴を確認してください。",
      );

    const past = entryContentAt(db, point.targetId, historyId);
    const current = findEntry(db, point.targetId);
    if (current)
      return saveNextVersion(
        db,
        "restore",
        current,
        applyRestorable(current, past),
        actor.username,
      );
    return reviveEntry(db, latest, past, actor.username);
  });
}

/** 削除済みエントリを同じ id で復活させる。slug は削除時点のもの、公開は OFF に戻す。 */
function reviveEntry(
  db: Database,
  deletion: HistoryRecord,
  past: EntryContent,
  username: string,
): Entry {
  const id = deletion.targetId;
  const slug = deletion.targetKey;
  if (findEntryIdBySlug(db, slug) !== undefined)
    throw new DomainError(
      "conflict",
      `slug「${slug}」が別のエントリで使われているため復元できません。`,
      { slug: "既に使われています（重複）" },
    );
  const entry: Entry = {
    ...past,
    slug,
    published: false,
    id,
    version: (deletion.version ?? 0) + 1,
    createdAt: findCreatedAt(db, "entry", id),
    updatedAt: new Date().toISOString(),
    updatedBy: username,
  };
  insertEntry(db, entry);
  record(db, "restore", entry, null, entry);
  return entry;
}
