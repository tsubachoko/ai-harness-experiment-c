import { LEGACY_OWNER } from "../../domain/constraints.ts";
import {
  type Entry,
  type EntryContent,
  type EntryState,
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
  isSameContent,
} from "../../domain/history.ts";
import { can, canOwnEntries } from "../../domain/roles.ts";
import type { User } from "../../domain/user.ts";
import { type Database, transaction } from "../database.server.ts";
import {
  deleteEntryRow,
  type EntryFilter,
  findEntry,
  findEntryIdBySlug,
  findEntryOwner,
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
  findValueBefore,
} from "../repositories/history.server.ts";
import { listUserRows } from "../repositories/users.server.ts";
import { assertCanChange, authorize } from "./authorization.server.ts";

const NOT_FOUND = "エントリが見つかりません。削除された可能性があります。";

export function getEntry(db: Database, id: number): Entry {
  const entry = findEntry(db, id);
  if (!entry) throw new DomainError("not_found", NOT_FOUND);
  return entry;
}

export function entryExists(db: Database, id: number): boolean {
  return findEntry(db, id) !== undefined;
}

/** 担当者に指定できるユーザー名（F-OWN-3）。 */
export function listOwnerCandidates(db: Database): string[] {
  return listUserRows(db)
    .filter(canOwnEntries)
    .map((user) => user.username);
}

/** 担当者。削除済みなら削除時点の担当者（F-OWN-7）。 */
export function ownerOf(db: Database, id: number): string {
  const owner = findEntryOwner(db, id);
  if (owner !== undefined) return owner;
  const deletion = findLatestHistory(db, "entry", id);
  return (deletion && findValueBefore(db, deletion.id, "owner")) ?? LEGACY_OWNER;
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

/** 変更後の状態を履歴に記録する。before / after の null は、作成前・削除後。 */
function record(
  db: Database,
  action: HistoryAction,
  { id, version }: { id: number; version: number },
  { at, actor }: { at: string; actor: string },
  before: EntryState | null,
  after: EntryState | null,
): void {
  const slug = (after ?? before)?.slug ?? "";
  appendHistory(db, {
    at,
    actor,
    targetType: "entry",
    targetId: id,
    targetKey: slug,
    previousKey: before && before.slug !== slug ? before.slug : null,
    action,
    version,
    changes: diffEntry(before, after),
  });
}

function assertNotStale(current: Entry, loadedVersion: number, refused: string): void {
  if (current.version === loadedVersion) return;
  throw new DomainError(
    "conflict",
    `競合: 他の利用者（${current.updatedBy}）が先に更新したため${refused}。` +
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
      publishedVersion: null,
      owner: actor.username,
      version: 1,
      createdAt: now,
      updatedAt: now,
      updatedBy: actor.username,
    };
    const created = { ...entry, id: insertEntry(db, entry) };
    record(db, "create", created, { at: now, actor: actor.username }, null, created);
    return created;
  });
}

function saveNextVersion(
  db: Database,
  action: HistoryAction,
  current: Entry,
  content: EntryContent,
  actor: string,
): Entry {
  const at = new Date().toISOString();
  const next = {
    ...current,
    ...content,
    version: current.version + 1,
    updatedAt: at,
    updatedBy: actor,
  };
  updateEntryRow(db, next);
  record(db, action, next, { at, actor }, current, next);
  return next;
}

/** 内容ではない状態（公開版・担当者）を変える。version と更新日時・更新者は変わらない。 */
function changeStatus(
  db: Database,
  action: HistoryAction,
  current: Entry,
  status: Partial<Pick<Entry, "publishedVersion" | "owner">>,
  actor: string,
): Entry {
  const next = { ...current, ...status };
  updateEntryRow(db, next);
  record(db, action, next, { at: new Date().toISOString(), actor }, current, next);
  return next;
}

/**
 * 送信された担当者のうち、変更しようとしているものを返す。変更しないなら undefined。
 * raw.loadedOwner は画面を読み込んだ時点の担当者。担当者の変更では version が増えないので、
 * 他の admin が先に付け替えた担当者を黙って元へ戻さないよう、別に比べる。
 */
function readNewOwner(
  db: Database,
  actor: User,
  current: Entry,
  raw: RawFields,
  fields: FieldReader,
): string | undefined {
  const loaded = raw.loadedOwner ?? current.owner;
  const owner = raw.owner ?? loaded;
  if (owner === loaded || owner === current.owner) return undefined;
  if (!can(actor.role, "entry:manage"))
    throw new DomainError("forbidden", "担当者を変更できるのは admin だけです。");
  if (loaded !== current.owner)
    throw new DomainError(
      "conflict",
      `競合: 他の admin が先に担当者を「${current.owner}」へ変更したため保存していません。`,
    );
  if (!listOwnerCandidates(db).includes(owner))
    fields.fail("owner", "ロールが editor または admin の、有効なユーザーから選んでください");
  return owner;
}

/** 編集フォームの保存。担当者だけの変更では version を増やさない（F-OWN-4）。 */
export function updateEntry(db: Database, actorId: number, id: number, raw: RawFields): Entry {
  return transaction(db, () => {
    const actor = authorize(db, actorId, "entry:write");
    const current = getEntry(db, id);
    assertCanChange(actor, current.owner);
    const fields = new FieldReader(raw);
    const loadedVersion = fields.revision("version");
    const content = readEntryContent(fields, (slug) => {
      const other = findEntryIdBySlug(db, slug);
      return other !== undefined && other !== id;
    });
    if (!fields.errors.version) assertNotStale(current, loadedVersion, "保存していません");
    const owner = readNewOwner(db, actor, current, raw, fields);
    fields.throwIfInvalid();

    const saved =
      owner !== undefined && isSameContent(current, content)
        ? current
        : saveNextVersion(db, "update", current, content, actor.username);
    if (owner === undefined) return saved;
    return changeStatus(db, "owner_change", saved, { owner }, actor.username);
  });
}

/** 読み込んだ時点の version の内容を公開版にする（F-PUB-1, F-PUB-4）。 */
export function publishEntry(db: Database, actorId: number, id: number, raw: RawFields): Entry {
  return transaction(db, () => {
    const actor = authorize(db, actorId, "entry:write");
    const current = getEntry(db, id);
    assertCanChange(actor, current.owner);
    const fields = new FieldReader(raw);
    const loadedVersion = fields.revision("version");
    fields.throwIfInvalid();
    assertNotStale(current, loadedVersion, "公開していません");
    const status = { publishedVersion: current.version };
    return changeStatus(db, "publish", current, status, actor.username);
  });
}

/** 公開をやめる（F-PUB-2）。内容によらない操作なので、version は比べない。 */
export function unpublishEntry(db: Database, actorId: number, id: number): Entry {
  return transaction(db, () => {
    const actor = authorize(db, actorId, "entry:write");
    const current = getEntry(db, id);
    assertCanChange(actor, current.owner);
    if (current.publishedVersion === null)
      throw new DomainError("conflict", "このエントリは既に非公開です。");
    return changeStatus(db, "unpublish", current, { publishedVersion: null }, actor.username);
  });
}

export function deleteEntry(db: Database, actorId: number, id: number, raw: RawFields): Entry {
  return transaction(db, () => {
    const actor = authorize(db, actorId, "entry:write");
    const current = getEntry(db, id);
    assertCanChange(actor, current.owner);
    const fields = new FieldReader(raw);
    const loadedVersion = fields.revision("version");
    fields.throwIfInvalid();
    assertNotStale(current, loadedVersion, "削除していません");
    deleteEntryRow(db, id);
    const by = { at: new Date().toISOString(), actor: actor.username };
    record(db, "delete", current, by, current, null);
    return current;
  });
}

/**
 * 履歴 historyId の時点の内容を新しいバージョンとして保存する（F-HIST-4）。
 * 公開状態と担当者は変えない（F-PUB-6）。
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
    assertCanChange(actor, ownerOf(db, point.targetId));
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

/**
 * 削除済みエントリを同じ id で復活させる。slug は削除時点のもの。
 * 非公開とし（F-PUB-6）、担当者は復元した人にする（F-OWN-7）。
 */
function reviveEntry(
  db: Database,
  deletion: HistoryRecord,
  past: EntryContent,
  actor: string,
): Entry {
  const id = deletion.targetId;
  const slug = deletion.targetKey;
  if (findEntryIdBySlug(db, slug) !== undefined)
    throw new DomainError(
      "conflict",
      `slug「${slug}」が別のエントリで使われているため復元できません。`,
      { slug: "既に使われています（重複）" },
    );
  const at = new Date().toISOString();
  const entry: Entry = {
    ...past,
    slug,
    publishedVersion: null,
    owner: actor,
    id,
    version: (deletion.version ?? 0) + 1,
    createdAt: findCreatedAt(db, "entry", id),
    updatedAt: at,
    updatedBy: actor,
  };
  insertEntry(db, entry);
  record(db, "restore", entry, { at, actor }, null, entry);
  return entry;
}
