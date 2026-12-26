import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { type Entry, type PublicState, publicStateOf } from "../../app/domain/entry.ts";
import { DomainError, type DomainErrorCode } from "../../app/domain/errors.ts";
import type { RawFields } from "../../app/domain/fields.ts";
import { type Database, openDatabase } from "../../app/server/database.server.ts";
import * as entries from "../../app/server/services/entries.server.ts";
import * as history from "../../app/server/services/history.server.ts";
import { findIntegrityProblems } from "../../app/server/services/integrity.server.ts";
import * as sessions from "../../app/server/services/sessions.server.ts";
import * as users from "../../app/server/services/users.server.ts";

const ADMIN = 1;
const EDITOR = 2;
const VIEWER = 3;

const newDirectory = () => mkdtempSync(path.join(tmpdir(), "cms-test-"));
let template: string;
let directory: string;
let db: Database;

// 固定ユーザーの登録（パスワードのハッシュ計算）は遅いので、1 度だけ行って複製する。
beforeAll(() => {
  template = newDirectory();
  openDatabase(template, users.seedFixedUsers).close();
});
afterAll(() => rmSync(template, { recursive: true }));

beforeEach(() => {
  directory = newDirectory();
  cpSync(template, directory, { recursive: true });
  db = openDatabase(directory, () => {
    throw new Error("初期データが複製されていません");
  });
});

/** どのテストの後でも不変条件が成り立つことを確かめる（DI-2, DI-4, DI-5）。 */
afterEach(() => {
  vi.useRealTimers();
  const problems = findIntegrityProblems(db);
  db.close();
  rmSync(directory, { recursive: true });
  expect(problems).toEqual([]);
});

const raw = (patch: RawFields = {}): RawFields => ({
  name: "名前",
  slug: "sample",
  description: "",
  body: '{"a":1}',
  outputFormat: "pretty",
  ...patch,
});
const create = (patch: RawFields = {}) => entries.createEntry(db, EDITOR, raw(patch));
const update = (entry: Entry, patch: RawFields, actor = EDITOR) =>
  entries.updateEntry(db, actor, entry.id, raw({ version: String(entry.version), ...patch }));
const publish = (entry: Entry, actor = EDITOR) =>
  entries.publishEntry(db, actor, entry.id, { version: String(entry.version) });
const unpublish = (entry: Entry, actor = EDITOR) => entries.unpublishEntry(db, actor, entry.id);
const remove = (entry: Entry, actor = EDITOR) =>
  entries.deleteEntry(db, actor, entry.id, { version: String(entry.version) });
/** 担当者だけを変える。内容は raw() のままであることが前提。 */
const assign = (entry: Entry, owner: string, actor = ADMIN) =>
  update(entry, { owner, loadedOwner: entry.owner }, actor);
const historyOf = (entry: Entry) =>
  history.listHistory(
    db,
    { targetType: "entry", targetId: entry.id, targetKey: "", actor: "" },
    { limit: 100, offset: 0 },
  ).items;
const allHistory = (filter: Partial<Parameters<typeof history.listHistory>[1]> = {}) =>
  history.listHistory(
    db,
    { targetType: undefined, targetId: undefined, targetKey: "", actor: "", ...filter },
    { limit: 1000, offset: 0 },
  ).items;
const restore = (entry: Entry, historyId: number, actor = EDITOR) =>
  entries.restoreEntry(db, actor, historyId, { latest: String(historyOf(entry)[0]?.id) });

async function rejection(run: () => unknown): Promise<DomainError> {
  try {
    await run();
  } catch (error) {
    if (error instanceof DomainError) return error;
    throw error;
  }
  throw new Error("拒否されるはずの操作が成功しました");
}
async function expectRejected(code: DomainErrorCode, run: () => unknown): Promise<DomainError> {
  const before = allHistory().length;
  const error = await rejection(run);
  expect(error.code).toBe(code);
  expect(allHistory()).toHaveLength(before);
  return error;
}

describe("エントリ", () => {
  it("F-ENTRY-1/2 作成で version 1、更新のたびに 1 増える（変更なしの保存も含む）", () => {
    const created = create();
    expect(created).toMatchObject({ version: 1, publishedVersion: null, updatedBy: "editor" });
    const renamed = update(created, { slug: "renamed" });
    expect(renamed).toMatchObject({ version: 2, slug: "renamed", publishedVersion: null });
    expect(renamed.createdAt).toBe(created.createdAt);
    expect(update(renamed, { slug: "renamed" }).version).toBe(3);
    expect(historyOf(created)[0]?.changes).toEqual([]);
  });

  it("DI-1 slug の重複は作成でも変更でも拒否し、自分自身の slug は許す", async () => {
    create();
    const other = create({ slug: "other" });
    expect((await expectRejected("validation", () => create())).fieldErrors.slug).toContain("重複");
    await expectRejected("validation", () => update(other, { slug: "sample" }));
    expect(update(other, { slug: "other" }).version).toBe(2);
  });

  it("F-ENTRY-3 古い version・version なしの保存と削除を拒否する", async () => {
    const entry = create();
    update(entry, { name: "先勝ち" });
    const error = await expectRejected("conflict", () => update(entry, { name: "後発" }));
    expect(error.message).toContain("競合");
    await expectRejected("conflict", () => remove(entry));
    await expectRejected("validation", () => update(entry, { version: undefined }));
    expect(entries.getEntry(db, entry.id).name).toBe("先勝ち");
  });

  it("F-ENTRY-4/5 F-PUB-5 削除すると公開も止まり、slug を再利用でき、履歴は混ざらない", async () => {
    const entry = publish(create());
    expect(entries.getPublicEntry(db, "sample")).toBeDefined();
    create({ slug: "hidden" });
    expect(entries.getPublicEntry(db, "hidden")).toBeUndefined();
    remove(entry);
    expect(entries.getPublicEntry(db, "sample")).toBeUndefined();
    await expectRejected("not_found", () => update(entry, {}));
    const reused = create();
    expect(reused.id).not.toBe(entry.id);
    expect(historyOf(entry).map((item) => item.action)).toEqual(["delete", "publish", "create"]);
    expect(historyOf(reused).map((item) => item.action)).toEqual(["create"]);
  });

  it("F-HIST-4 F-PUB-6 復元は内容と出力形式だけを戻し、公開版と担当者は変えない", () => {
    const v1 = create({ outputEnvelope: "on" });
    const v2 = update(v1, {
      name: "新",
      slug: "new-slug",
      description: "d",
      body: "2",
      outputFormat: "minified",
    });
    publish(v2);
    const restored = restore(v2, historyOf(v2).at(-1)?.id ?? 0, ADMIN);
    expect(restored).toMatchObject({
      name: "名前",
      description: "",
      body: '{"a":1}',
      outputFormat: "pretty",
      outputEnvelope: true,
      slug: "new-slug",
      publishedVersion: 2,
      owner: "editor",
      version: 3,
    });
    expect(entries.getPublicEntry(db, "new-slug")).toMatchObject({ version: 2, body: "2" });
    expect(historyOf(v2)[0]).toMatchObject({ action: "restore", version: 3 });
  });

  it("F-HIST-4 F-PUB-6 削除済みは同じ id・続きの version・非公開で復元し、任意の時点を選べる", () => {
    const v1 = create();
    const v2 = publish(update(v1, { body: "2" }));
    remove(v2);
    const [deletion, , , creation] = historyOf(v1);
    const restored = restore(v1, deletion?.id ?? 0);
    expect(restored).toMatchObject({ id: v1.id, version: 3, body: "2", publishedVersion: null });
    expect(entries.getPublicEntry(db, "sample")).toBeUndefined();
    expect(restored.createdAt).toBe(v1.createdAt);
    remove(restored);
    expect(restore(v1, creation?.id ?? 0)).toMatchObject({ version: 4, body: '{"a":1}' });
  });

  it("F-HIST-4 slug が再利用済みなら復元を拒否し、空けば復元できる", async () => {
    const entry = create();
    remove(entry);
    const reused = create();
    const deletion = historyOf(entry)[0]?.id ?? 0;
    const error = await expectRejected("conflict", () => restore(entry, deletion));
    expect(error.message).toContain("sample");
    update(reused, { slug: "moved" });
    expect(restore(entry, deletion).slug).toBe("sample");
  });

  it("復元も、表示後に変更があれば競合として拒否する", async () => {
    const entry = create();
    const creation = historyOf(entry)[0]?.id ?? 0;
    update(entry, { name: "後の変更" });
    await expectRejected("conflict", () =>
      entries.restoreEntry(db, EDITOR, creation, { latest: String(creation) }),
    );
  });

  it("存在しない履歴やユーザーの履歴からは復元できない", async () => {
    await expectRejected("not_found", () => entries.restoreEntry(db, EDITOR, 1, { latest: "1" }));
    await expectRejected("not_found", () => entries.restoreEntry(db, EDITOR, 999, { latest: "1" }));
  });

  it("F-AUTH-5 F-ENTRY-7 viewer はどの書き込みもできない", async () => {
    const entry = create();
    const version = { version: "1" };
    const id = historyOf(entry)[0]?.id ?? 0;
    await expectRejected("forbidden", () => entries.createEntry(db, VIEWER, raw({ slug: "x" })));
    await expectRejected("forbidden", () =>
      entries.updateEntry(db, VIEWER, entry.id, raw(version)),
    );
    await expectRejected("forbidden", () => entries.deleteEntry(db, VIEWER, entry.id, version));
    await expectRejected("forbidden", () => publish(entry, VIEWER));
    publish(entry);
    await expectRejected("forbidden", () => unpublish(entry, VIEWER));
    await expectRejected("forbidden", () =>
      entries.restoreEntry(db, VIEWER, id, { latest: String(id) }),
    );
  });

  it("F-LIST-4 同じ時刻に保存されたものは保存した順に並び、公開や担当者の変更では入れ替わらない", () => {
    vi.useFakeTimers({ now: 0, toFake: ["Date"] });
    const [first, second, third] = ["a", "b", "c"].map((slug) => create({ slug }));
    if (!first || !second || !third) throw new Error("作成されていません");
    const order = () => entries.listEntries(db, EVERY_ENTRY, PAGE).items.map(({ slug }) => slug);
    expect(order()).toEqual(["c", "b", "a"]);
    publish(first);
    update(second, { slug: "b", owner: "admin" }, ADMIN);
    expect(order()).toEqual(["c", "b", "a"]);
    update(first, { slug: "a" });
    expect(order()).toEqual(["a", "c", "b"]);
  });

  it("F-LIST-2/3/4 F-OWN-6 検索・公開状態・担当者・並び順", () => {
    const a = create({ slug: "alpha", name: "Éclair 100%" });
    const b = entries.createEntry(db, ADMIN, raw({ slug: "beta", name: "Beta" }));
    update(a, { slug: "alpha", name: "Éclair 100%" });
    // 公開しても並び順は変わらない（更新日時は内容が保存された日時）。
    publish(b, ADMIN);
    const search = (query: string, state?: PublicState, owner?: string) =>
      entries
        .listEntries(db, { query, state, owner }, { limit: 10, offset: 0 })
        .items.map((item) => item.slug);
    expect(search("")).toEqual(["alpha", "beta"]);
    expect(search("ÉCLAIR")).toEqual(["alpha"]);
    expect(search("éclair")).toEqual(["alpha"]);
    expect(search("ALPH")).toEqual(["alpha"]);
    expect(search("%")).toEqual(["alpha"]);
    expect(search("_")).toEqual([]);
    expect(search("", "published")).toEqual(["beta"]);
    expect(search("", "unpublished")).toEqual(["alpha"]);
    expect(search("", "stale")).toEqual([]);
    update(b, { slug: "beta", name: "Beta" }, ADMIN);
    expect(search("", "stale")).toEqual(["beta"]);
    expect(search("", "published")).toEqual([]);
    expect(search("a", "stale")).toEqual(["beta"]);
    expect(search("", undefined, "editor")).toEqual(["alpha"]);
    expect(search("a", "stale", "admin")).toEqual(["beta"]);
    expect(search("a", "stale", "editor")).toEqual([]);
    expect(search("alp", undefined, "admin")).toEqual([]);
  });

  it("F-HIST-6 F-PUB-3 無作為な操作列でも、履歴の適用結果と配信内容が常に正しい", () => {
    let seed = 7;
    const random = (n: number) => {
      seed = (seed * 48271) % 2147483647;
      return seed % n;
    };
    const known = new Map<number, Entry>();
    const alive = new Set<number>();
    /** 「公開」した時点の本文だけを覚える単純なモデル。配信される本文はこれと一致するはず。 */
    const published = new Map<number, string>();
    const pick = <T>(items: T[]) => items[random(Math.max(items.length, 1))];
    const operations: Record<string, (target: Entry, patch: RawFields) => Entry> = {
      create: (_, patch) => create(patch),
      update: (target, patch) => update(target, patch, ADMIN),
      publish: (target) => publish(target, ADMIN),
      unpublish: (target) => unpublish(target, ADMIN),
      remove: (target) => remove(target, ADMIN),
      restore: (target) => restore(target, pick(historyOf(target))?.id ?? 0, ADMIN),
      assign: (target) =>
        update(target, { ...asFields(target), owner: pick(["admin", "editor"]) }, ADMIN),
    };
    const kinds = Object.keys(operations);
    const succeeded = new Map<string, number>();
    for (let step = 0; step < 700; step++) {
      const patch = {
        slug: pick(["a", "b", "c", "d"]),
        name: `n${random(3)}`,
        body: String(random(3)),
        outputEnvelope: random(2) ? "on" : "",
      };
      // 大半は存在するエントリに、ときどき削除済みにも操作する。
      const target = known.get(pick([...(random(3) ? alive : known.keys())]) ?? 0);
      const kind = target ? (pick(kinds) as string) : "create";
      try {
        const result = operations[kind]?.(target as Entry, patch) as Entry;
        known.set(result.id, result);
        succeeded.set(kind, (succeeded.get(kind) ?? 0) + 1);
        if (kind === "remove") alive.delete(result.id);
        else alive.add(result.id);
        if (kind === "publish") published.set(result.id, result.body);
        if (kind === "unpublish" || kind === "remove") published.delete(result.id);
      } catch (error) {
        if (!(error instanceof DomainError)) throw error;
      }
      const { items } = entries.listEntries(db, EVERY_ENTRY, PAGE);
      expect(items).toHaveLength(alive.size);
      for (const { id, slug } of items)
        expect(entries.getPublicEntry(db, slug)?.body).toBe(published.get(id));
      if (step % 100 === 0) expect(findIntegrityProblems(db)).toEqual([]);
    }
    for (const kind of kinds) expect(succeeded.get(kind), kind).toBeGreaterThan(10);
  });
});

/** 現在の内容をそのまま送るフォームの値。 */
const asFields = (entry: Entry): RawFields => ({
  name: entry.name,
  slug: entry.slug,
  description: entry.description,
  body: entry.body,
  outputFormat: entry.outputFormat,
  outputEnvelope: entry.outputEnvelope ? "on" : "",
});
const PAGE = { limit: 10, offset: 0 };
const EVERY_ENTRY = { query: "", state: undefined, owner: undefined };

describe("公開版の分離", () => {
  const delivered = (slug = "sample") => entries.getPublicEntry(db, slug);

  it("F-PUB-1/2 公開・非公開を、version を増やさずに切り替え、履歴に残す", async () => {
    const v2 = update(create(), { name: "二" });
    const published = publish(v2);
    expect(published).toEqual({ ...v2, publishedVersion: 2 });
    expect(unpublish(published)).toEqual(v2);
    expect(delivered()).toBeUndefined();
    const [off, on] = historyOf(v2);
    expect(off).toMatchObject({ action: "unpublish", version: 2, actor: "editor" });
    expect(on).toMatchObject({ action: "publish", version: 2, actor: "editor" });
    const change = { attribute: "publishedVersion", truncated: false };
    expect(on?.changes).toEqual([{ ...change, before: null, after: "2" }]);
    expect(off?.changes).toEqual([{ ...change, before: "2", after: null }]);
    await expectRejected("conflict", () => unpublish(v2));
  });

  it("F-PUB-3 F-ENTRY-6 本文は公開するまで、出力設定と slug は保存した時点で反映される", () => {
    const v1 = publish(create());
    const v2 = update(v1, {
      body: "2",
      slug: "moved",
      outputFormat: "minified",
      outputEnvelope: "on",
    });
    expect(publicStateOf(v2)).toBe("stale");
    expect(delivered()).toBeUndefined();
    expect(delivered("moved")).toEqual({
      slug: "moved",
      version: 1,
      updatedAt: v1.updatedAt,
      body: '{"a":1}',
      outputFormat: "minified",
      outputEnvelope: true,
    });
    const v3 = publish(update(v2, { slug: "moved", body: "2", name: "名前だけ変更" }));
    expect(publicStateOf(v3)).toBe("published");
    expect(delivered("moved")).toMatchObject({ version: 3, updatedAt: v3.updatedAt, body: "2" });
  });

  it("F-PUB-4 読み込み後に更新されたエントリの公開を、競合として拒否する", async () => {
    const v1 = create();
    const v2 = update(v1, { body: "2" });
    const error = await expectRejected("conflict", () => publish(v1));
    expect(error.message).toContain("競合");
    await expectRejected("validation", () => entries.publishEntry(db, EDITOR, v1.id, {}));
    expect(delivered()).toBeUndefined();
    publish(v2);
    expect(delivered()?.body).toBe("2");
  });
});

describe("担当者", () => {
  const addEditor = () => users.createUser(db, ADMIN, { ...newUser, role: "editor" });

  it("F-OWN-1/2 担当者は作成者。他の editor はどの変更もできず、admin はできる", async () => {
    const other = (await addEditor()).id;
    const entry = publish(create());
    expect(entry.owner).toBe("editor");
    const creation = historyOf(entry).at(-1)?.id ?? 0;
    for (const operation of [
      () => update(entry, {}, other),
      () => publish(entry, other),
      () => unpublish(entry, other),
      () => remove(entry, other),
      () => restore(entry, creation, other),
    ]) {
      const error = await expectRejected("forbidden", operation);
      expect(error.message).toContain("担当者は「editor」");
    }
    const v2 = update(entry, { body: "2" }, ADMIN);
    publish(v2, ADMIN);
    unpublish(v2, ADMIN);
    const v3 = restore(entry, creation, ADMIN);
    expect(v3).toMatchObject({ version: 3, owner: "editor", updatedBy: "admin" });
    remove(v3, ADMIN);
  });

  it("F-OWN-3/4 担当者の変更は admin だけができ、version を増やさず履歴に残す", async () => {
    await addEditor();
    const entry = publish(create());
    await expectRejected("forbidden", () => assign(entry, "second", EDITOR));
    const assigned = assign(entry, "second");
    expect(assigned).toEqual({ ...entry, owner: "second" });
    expect(historyOf(entry)[0]).toMatchObject({
      action: "owner_change",
      actor: "admin",
      version: 1,
      changes: [{ attribute: "owner", before: "editor", after: "second" }],
    });
    await expectRejected("forbidden", () => update(assigned, {}));

    // 内容も同時に変えたら、更新と担当者変更の 2 件になる。
    const both = update(assigned, { name: "新", owner: "admin" }, ADMIN);
    expect(both).toMatchObject({ name: "新", owner: "admin", version: 2, publishedVersion: 1 });
    expect(historyOf(entry).slice(0, 2)).toMatchObject([
      { action: "owner_change", version: 2 },
      { action: "update", version: 2 },
    ]);
  });

  it("F-OWN-3 editor / admin の有効なユーザーだけを担当者に指定できる", async () => {
    const second = await addEditor();
    const entry = create();
    await change(second.id, { active: "" });
    for (const owner of ["viewer", "second", "nobody", ""]) {
      const error = await expectRejected("validation", () => assign(entry, owner));
      expect(Object.keys(error.fieldErrors)).toEqual(["owner"]);
    }
    expect(entries.listOwnerCandidates(db)).toEqual(["admin", "editor"]);
  });

  it("他の admin が先に付け替えた担当者を、古い画面からの保存で戻さない", async () => {
    await addEditor();
    const entry = create();
    assign(entry, "second");
    const stale = { loadedOwner: "editor" };
    await expectRejected("conflict", () => update(entry, { ...stale, owner: "admin" }, ADMIN));
    // 担当者に触れずに内容だけを保存した場合は、付け替えを保ったまま保存できる。
    expect(update(entry, { ...stale, owner: "editor", name: "新" }, ADMIN).owner).toBe("second");
  });

  it("F-OWN-5 降格・無効化しても担当者は変わらず、admin だけが変更・付け替えできる", async () => {
    const second = await addEditor();
    const entry = entries.createEntry(db, second.id, raw());
    for (const patch of [{ role: "viewer" }, { role: "editor", active: "" }]) {
      await change(second.id, patch);
      expect(entries.getEntry(db, entry.id).owner).toBe("second");
      await expectRejected("forbidden", () => update(entry, {}, second.id));
      await expectRejected("forbidden", () => update(entry, {}));
    }
    const updated = update(entry, { name: "代理", owner: "second" }, ADMIN);
    expect(updated.owner).toBe("second");
    expect(update(updated, { name: "代理", owner: "editor" }, ADMIN).owner).toBe("editor");
  });

  it("F-OWN-7 削除済みの復元は削除時点の担当者か admin に限り、復元した人が担当者になる", async () => {
    const other = (await addEditor()).id;
    const entry = create();
    remove(assign(entry, "second"), ADMIN);
    const deletion = historyOf(entry)[0]?.id ?? 0;
    await expectRejected("forbidden", () => restore(entry, deletion));
    const revived = restore(entry, deletion, other);
    expect(revived).toMatchObject({ owner: "second", version: 2, publishedVersion: null });
    remove(revived, ADMIN);
    expect(restore(entry, deletion, ADMIN).owner).toBe("admin");
  });
});

describe("履歴", () => {
  it("F-HIST-5 DB 上でも更新・削除できない", () => {
    create();
    for (const sql of [
      "DELETE FROM history",
      "UPDATE history SET actor = 'x'",
      "DELETE FROM history_changes",
      "UPDATE history_changes SET after_value = 'x'",
    ])
      expect(() => db.exec(sql)).toThrow("append-only");
  });

  it("DI-3 履歴を記録できなければ本体の変更も取り消される", () => {
    const entry = create();
    db.exec("CREATE TRIGGER broken BEFORE INSERT ON history BEGIN SELECT RAISE(ABORT, 'x'); END");
    expect(() => update(entry, { name: "失敗" })).toThrow();
    expect(() => create({ slug: "other" })).toThrow();
    expect(() => remove(entry)).toThrow();
    expect(() => publish(entry)).toThrow();
    expect(() => assign(entry, "admin")).toThrow();
    db.exec("DROP TRIGGER broken");
    expect(entries.getEntry(db, entry.id)).toEqual(entry);
    expect(update(entry, { name: "再試行" }).version).toBe(2);
  });

  it("F-HIST-2 種別・識別子（変更前後どちらの slug でも）・操作者で絞り込める", async () => {
    const entry = create({ slug: "before" });
    update(entry, { slug: "after" });
    await users.createUser(db, ADMIN, { ...newUser, username: "before" });
    const actions = (filter: Parameters<typeof allHistory>[0]) =>
      allHistory(filter).map((item) => `${item.targetType}:${item.action}`);
    expect(actions({ targetKey: "before" })).toEqual([
      "user:create",
      "entry:update",
      "entry:create",
    ]);
    expect(actions({ targetKey: "after" })).toEqual(["entry:update"]);
    expect(actions({ targetKey: "before", targetType: "user" })).toEqual(["user:create"]);
    expect(actions({ actor: "admin" })).toEqual(["user:create"]);
  });

  it("整合性検査は、履歴とのずれ・途中の欠落を検出できる", () => {
    const entry = create();
    update(entry, { name: "2" });
    db.exec("UPDATE entries SET name = 'ずれ', version = 9");
    expect(findIntegrityProblems(db)).toHaveLength(2);
    db.exec("UPDATE entries SET name = '2', version = 2, published_version = 1, owner = 'admin'");
    expect(findIntegrityProblems(db)).toEqual([
      "エントリ 1: publishedVersion が履歴の適用結果と一致しません",
      "エントリ 1: owner が履歴の適用結果と一致しません",
      "エントリ 1: 公開の有無 が履歴の適用結果と一致しません",
    ]);
    db.exec("UPDATE entries SET published_version = NULL, owner = 'editor'");
    db.exec("UPDATE users SET role = 'admin' WHERE id = 3");
    expect(findIntegrityProblems(db)).toHaveLength(1);
    db.exec("UPDATE users SET role = 'viewer' WHERE id = 3");
  });

  it("一覧では長い値を省略し、詳細では全文を返す", () => {
    const body = `"${"x".repeat(5000)}"`;
    const [item] = historyOf(create({ body }));
    const preview = item?.changes.find((change) => change.attribute === "body");
    expect(preview?.truncated).toBe(true);
    expect(preview?.after?.length).toBeLessThan(1000);
    const full = history.getHistory(db, item?.id ?? 0);
    expect(full.changes.find((change) => change.attribute === "body")?.after).toBe(body);
  });
});

const newUser: RawFields = {
  username: "second",
  password: "password1",
  role: "admin",
  active: "on",
};
const change = (id: number, patch: RawFields, actor = ADMIN) => {
  const current = users.getUser(db, ADMIN, id);
  return users.updateUser(db, actor, id, {
    role: current.role,
    active: current.active ? "on" : "",
    version: String(current.version),
    ...patch,
  });
};

describe("ユーザー", () => {
  it("F-USER-1 変更したものだけが 1 件ずつ履歴に残り、パスワードは残らない", async () => {
    const user = await users.createUser(db, ADMIN, newUser);
    await change(user.id, { role: "viewer", active: "", password: "secret-value" });
    await change(user.id, { active: "on" });
    expect((await change(user.id, {})).changed).toBe(false);
    const items = allHistory({ targetKey: "second" });
    expect(items.map((item) => item.action)).toEqual([
      "activate",
      "password_change",
      "deactivate",
      "role_change",
      "create",
    ]);
    expect(JSON.stringify(items)).not.toMatch(/secret-value|password1/);
    expect(JSON.stringify(users.listUsers(db, ADMIN))).not.toMatch(/hash|[0-9a-f]{32}/i);
  });

  it("DI-1 同じ username の同時作成は片方だけ成功する", async () => {
    const results = await Promise.allSettled([
      users.createUser(db, ADMIN, newUser),
      users.createUser(db, ADMIN, newUser),
    ]);
    expect(results.map((result) => result.status).sort()).toEqual(["fulfilled", "rejected"]);
  });

  it("F-USER-2 最後の有効な admin は降格も無効化もできない", async () => {
    for (const patch of [{ role: "viewer" }, { active: "" }]) {
      const error = await expectRejected("conflict", () => change(ADMIN, patch));
      expect(error.message).toContain("最後の有効な admin");
    }
  });

  it("F-USER-2 admin 同士が同時に互いを無効化・降格しても 1 人は残る", async () => {
    const second = await users.createUser(db, ADMIN, newUser);
    const third = await users.createUser(db, ADMIN, { ...newUser, username: "third" });
    // password の指定で、認可の確認と書き込みの間に非同期処理を挟ませる。
    const password = "new-password";
    const results = await Promise.allSettled([
      change(second.id, { active: "", password }, ADMIN),
      change(ADMIN, { role: "viewer", password }, second.id),
      change(third.id, { role: "editor", password }, second.id),
      change(second.id, { role: "editor", password }, third.id),
      change(ADMIN, { active: "", password }, third.id),
    ]);
    expect(results.some((result) => result.status === "fulfilled")).toBe(true);
    const admins = db
      .prepare("SELECT count(*) AS n FROM users WHERE role = 'admin' AND active = 1")
      .get();
    expect(admins?.n).toBeGreaterThanOrEqual(1);
  });

  it("認可の確認後、保存までの間に降格された admin の操作は通らない", async () => {
    const second = await users.createUser(db, ADMIN, newUser);
    // password の指定により、保存の前にハッシュ計算の待ちが入る。その間に操作者を降格する。
    const pending = change(VIEWER, { role: "admin", password: "new-password" }, second.id);
    db.exec(`UPDATE users SET role = 'viewer' WHERE id = ${second.id}`);
    expect((await rejection(() => pending)).code).toBe("forbidden");
    db.exec(`UPDATE users SET role = 'admin' WHERE id = ${second.id}`);
    expect(users.getUser(db, ADMIN, VIEWER).role).toBe("viewer");
  });

  it("F-USER-3 他に admin がいても自分のロール変更・無効化はできず、パスワードは変えられる", async () => {
    await users.createUser(db, ADMIN, newUser);
    for (const patch of [{ role: "editor" }, { active: "" }]) {
      const error = await expectRejected("conflict", () => change(ADMIN, patch));
      expect(error.message).toContain("自分自身");
    }
    expect((await change(ADMIN, { password: "changed-pass" })).changed).toBe(true);
  });

  it("F-USER-4 admin 以外は閲覧も変更もできない", async () => {
    for (const actor of [EDITOR, VIEWER]) {
      await expectRejected("forbidden", () => users.listUsers(db, actor));
      await expectRejected("forbidden", () => users.getUser(db, actor, ADMIN));
      await expectRejected("forbidden", () => users.createUser(db, actor, newUser));
      await expectRejected("forbidden", () => change(VIEWER, { role: "admin" }, actor));
    }
  });

  it("古い画面からの保存で他の admin の変更を巻き戻さない", async () => {
    await change(VIEWER, { role: "editor" });
    await expectRejected("conflict", () => change(VIEWER, { role: "viewer", version: "1" }));
  });
});

describe("セッション", () => {
  it("F-AUTH-2 誤りの理由は、ユーザーの有無を区別しない", async () => {
    const wrong = await expectRejected("validation", () => sessions.login(db, "admin", "x"));
    const unknown = await expectRejected("validation", () => sessions.login(db, "nobody", "x"));
    expect(unknown.message).toBe(wrong.message);
  });

  it("F-AUTH-3/6 無効化でログインもセッションも失効し、再有効化しても戻らない", async () => {
    const token = await sessions.login(db, "viewer", "viewer1234");
    expect(sessions.findSessionUser(db, token)?.username).toBe("viewer");
    await change(VIEWER, { active: "" });
    expect(sessions.findSessionUser(db, token)).toBeUndefined();
    const error = await expectRejected("forbidden", () =>
      sessions.login(db, "viewer", "viewer1234"),
    );
    expect(error.message).toContain("無効化");
    await change(VIEWER, { active: "on" });
    expect(sessions.findSessionUser(db, token)).toBeUndefined();
  });

  it("期限の切れたセッションは使えない", async () => {
    const token = await sessions.login(db, "viewer", "viewer1234");
    db.exec("UPDATE sessions SET expires_at = '2000-01-01T00:00:00.000Z'");
    expect(sessions.findSessionUser(db, token)).toBeUndefined();
  });

  it("F-AUTH-4 ログアウトしたセッションだけが失効する", async () => {
    const first = await sessions.login(db, "editor", "editor1234");
    const second = await sessions.login(db, "editor", "editor1234");
    sessions.logout(db, first);
    expect(sessions.findSessionUser(db, first)).toBeUndefined();
    expect(sessions.findSessionUser(db, second)?.username).toBe("editor");
  });

  it("パスワード変更で他のセッションが失効し、新しいパスワードだけが通る", async () => {
    const token = await sessions.login(db, "editor", "editor1234");
    await change(EDITOR, { password: "brand-new-1" });
    expect(sessions.findSessionUser(db, token)).toBeUndefined();
    await expectRejected("validation", () => sessions.login(db, "editor", "editor1234"));
    await sessions.login(db, "editor", "brand-new-1");
  });
});

describe("N-1 永続化", () => {
  it("開き直しても内容が残り、固定ユーザーは再登録されない", async () => {
    const entry = create();
    await change(ADMIN, { password: "changed-pass" });
    db.close();
    db = openDatabase(directory, () => {
      throw new Error("再初期化された");
    });
    expect(entries.getEntry(db, entry.id)).toEqual(entry);
    await sessions.login(db, "admin", "changed-pass");
  });
});
