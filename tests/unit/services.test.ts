import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Entry } from "../../app/domain/entry.ts";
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
const update = (entry: Entry, patch: RawFields) =>
  entries.updateEntry(db, EDITOR, entry.id, raw({ version: String(entry.version), ...patch }));
const remove = (entry: Entry) =>
  entries.deleteEntry(db, EDITOR, entry.id, { version: String(entry.version) });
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
const restore = (entry: Entry, historyId: number) =>
  entries.restoreEntry(db, EDITOR, historyId, { latest: String(historyOf(entry)[0]?.id) });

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
    expect(created).toMatchObject({ version: 1, published: false, updatedBy: "editor" });
    const renamed = update(created, { slug: "renamed", published: "on" });
    expect(renamed).toMatchObject({ version: 2, slug: "renamed", published: true });
    expect(renamed.createdAt).toBe(created.createdAt);
    expect(update(renamed, { slug: "renamed", published: "on" }).version).toBe(3);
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

  it("F-ENTRY-4/5 削除すると公開も止まり、slug を再利用でき、履歴は混ざらない", async () => {
    const entry = create({ published: "on" });
    expect(entries.getPublicEntry(db, "sample")).toBeDefined();
    create({ slug: "hidden" });
    expect(entries.getPublicEntry(db, "hidden")).toBeUndefined();
    remove(entry);
    expect(entries.getPublicEntry(db, "sample")).toBeUndefined();
    await expectRejected("not_found", () => update(entry, {}));
    const reused = create();
    expect(reused.id).not.toBe(entry.id);
    expect(historyOf(entry).map((item) => item.action)).toEqual(["delete", "create"]);
    expect(historyOf(reused).map((item) => item.action)).toEqual(["create"]);
  });

  it("F-HIST-4 復元は内容と出力形式だけを戻し、新しい version になる", () => {
    const v1 = create({ outputEnvelope: "on" });
    const v2 = update(v1, {
      name: "新",
      slug: "new-slug",
      description: "d",
      body: "2",
      published: "on",
      outputFormat: "minified",
    });
    const restored = restore(v2, historyOf(v2).at(-1)?.id ?? 0);
    expect(restored).toMatchObject({
      name: "名前",
      description: "",
      body: '{"a":1}',
      outputFormat: "pretty",
      outputEnvelope: true,
      slug: "new-slug",
      published: true,
      version: 3,
    });
    expect(historyOf(v2)[0]).toMatchObject({ action: "restore", version: 3 });
  });

  it("F-HIST-4 削除済みは同じ id・続きの version で復元し、任意の時点を選べる", () => {
    const v1 = create({ published: "on" });
    const v2 = update(v1, { body: "2", published: "on" });
    remove(v2);
    const [deletion, , creation] = historyOf(v1);
    const restored = restore(v1, deletion?.id ?? 0);
    expect(restored).toMatchObject({ id: v1.id, version: 3, body: "2", published: false });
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

  it("F-AUTH-5 viewer はどの書き込みもできない", async () => {
    const entry = create();
    const version = { version: "1" };
    const id = historyOf(entry)[0]?.id ?? 0;
    await expectRejected("forbidden", () => entries.createEntry(db, VIEWER, raw({ slug: "x" })));
    await expectRejected("forbidden", () =>
      entries.updateEntry(db, VIEWER, entry.id, raw(version)),
    );
    await expectRejected("forbidden", () => entries.deleteEntry(db, VIEWER, entry.id, version));
    await expectRejected("forbidden", () =>
      entries.restoreEntry(db, VIEWER, id, { latest: String(id) }),
    );
  });

  it("F-LIST-2/3/4 検索・公開状態・並び順", () => {
    const a = create({ slug: "alpha", name: "Éclair 100%" });
    create({ slug: "beta", name: "Beta", published: "on" });
    update(a, { slug: "alpha", name: "Éclair 100%" });
    const search = (query: string, published?: boolean) =>
      entries
        .listEntries(db, { query, published }, { limit: 10, offset: 0 })
        .items.map((item) => item.slug);
    expect(search("")).toEqual(["alpha", "beta"]);
    expect(search("ÉCLAIR")).toEqual(["alpha"]);
    expect(search("éclair")).toEqual(["alpha"]);
    expect(search("ALPH")).toEqual(["alpha"]);
    expect(search("%")).toEqual(["alpha"]);
    expect(search("_")).toEqual([]);
    expect(search("", true)).toEqual(["beta"]);
    expect(search("", false)).toEqual(["alpha"]);
    expect(search("a", true)).toEqual(["beta"]);
  });

  it("無作為な操作列でも、履歴の適用結果が常に現在の状態と一致する（F-HIST-6）", () => {
    let seed = 7;
    const random = (n: number) => {
      seed = (seed * 48271) % 2147483647;
      return seed % n;
    };
    const known = new Map<number, Entry>();
    const slugs = ["a", "b", "c", "d"];
    let succeeded = 0;
    for (let step = 0; step < 400; step++) {
      const patch = {
        slug: slugs[random(4)],
        name: `n${random(3)}`,
        body: String(random(3)),
        published: random(2) ? "on" : "",
        outputEnvelope: random(2) ? "on" : "",
      };
      const target = [...known.values()][random(Math.max(known.size, 1))];
      const kind = random(4);
      try {
        let result: Entry;
        if (!target || kind === 0) result = create(patch);
        else if (kind === 1) result = update(target, patch);
        else if (kind === 2) result = remove(target);
        else {
          const items = historyOf(target);
          result = restore(target, items[random(items.length)]?.id ?? 0);
        }
        known.set(result.id, result);
        succeeded++;
      } catch (error) {
        if (!(error instanceof DomainError)) throw error;
      }
      if (step % 50 === 0) expect(findIntegrityProblems(db)).toEqual([]);
    }
    expect(succeeded).toBeGreaterThan(100);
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
    db.exec("UPDATE entries SET name = '2', version = 2");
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
