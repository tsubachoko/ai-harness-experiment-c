import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { publicStateOf, renderPublicBody } from "../../app/domain/entry.ts";
import { type Database, openDatabase } from "../../app/server/database.server.ts";
import * as entries from "../../app/server/services/entries.server.ts";
import { listHistory } from "../../app/server/services/history.server.ts";
import { findIntegrityProblems } from "../../app/server/services/integrity.server.ts";
import { VERSION_1_RESPONSES, writeVersion1Data } from "../support/v1-data.ts";

const ADMIN = 1;
const EDITOR = 2;
const PAGE = { limit: 1000, offset: 0 };
const EVERY_ENTRY = { query: "", state: undefined, owner: undefined };

let directory: string;
let db: Database;
const open = () =>
  openDatabase(directory, () => {
    throw new Error("旧データが初期化された");
  });
const dump = () =>
  ["users", "entries", "history", "history_changes", "sqlite_sequence"].map((table) =>
    db.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all(),
  );
const find = (slug: string) =>
  entries.listEntries(db, { ...EVERY_ENTRY, query: slug }, PAGE).items[0];
const historyFor = (targetKey: string) =>
  listHistory(db, { targetType: "entry", targetId: undefined, targetKey, actor: "" }, PAGE).items;

beforeEach(() => {
  directory = mkdtempSync(path.join(tmpdir(), "cms-v1-"));
  writeVersion1Data(directory);
  db = open();
});
afterEach(() => {
  const problems = findIntegrityProblems(db);
  db.close();
  rmSync(directory, { recursive: true });
  expect(problems).toEqual([]);
});

describe("N-7 旧版のデータの移行", () => {
  it("公開エンドポイントの本文は変わらず、公開設定は publishedVersion、担当者は admin になる", () => {
    for (const [slug, { status, body }] of Object.entries(VERSION_1_RESPONSES)) {
      const entry = entries.getPublicEntry(db, slug);
      expect(entry !== undefined, slug).toBe(status === 200);
      if (entry) expect([...renderPublicBody(entry)].join(""), slug).toBe(body);
    }
    const { items } = entries.listEntries(db, EVERY_ENTRY, PAGE);
    expect(items).toHaveLength(7);
    for (const item of items) {
      const wasPublished = VERSION_1_RESPONSES[item.slug]?.status === 200;
      expect(publicStateOf(item), item.slug).toBe(wasPublished ? "published" : "unpublished");
      expect(item.owner).toBe("admin");
    }
  });

  it("既存の履歴を書き換えず、エントリごとに「移行」を 1 件だけ追記する", () => {
    const old = new DatabaseSync(":memory:");
    const source = mkdtempSync(path.join(tmpdir(), "cms-v1-"));
    writeVersion1Data(source);
    old.exec(`ATTACH '${path.join(source, "cms.sqlite")}' AS v1`);
    for (const table of ["history", "history_changes"]) {
      const before = old.prepare(`SELECT * FROM v1.${table} ORDER BY rowid`).all();
      const after = db.prepare(`SELECT * FROM ${table} ORDER BY rowid LIMIT ?`).all(before.length);
      expect(after).toEqual(before);
    }
    old.close();
    rmSync(source, { recursive: true });

    expect(historyFor("pub-pretty")[0]).toMatchObject({
      action: "migrate",
      actor: "(system)",
      version: 1,
      changes: [
        { attribute: "published", before: "true", after: null },
        { attribute: "publishedVersion", before: null, after: "1" },
        { attribute: "owner", before: null, after: "admin" },
      ],
    });
    expect(historyFor("draft")[0]?.changes).toHaveLength(2);
    expect(historyFor("deleted").map((item) => item.action)).toEqual(["delete", "create"]);
  });

  it("2 回目以降の起動では何も変わらない", () => {
    const migrated = dump();
    for (let restart = 0; restart < 2; restart++) {
      db.close();
      db = open();
    }
    expect(dump()).toEqual(migrated);
  });

  it("途中で失敗したら旧データのまま残り、次の起動でやり直せる", () => {
    db.close();
    rmSync(path.join(directory, "cms.sqlite"));
    writeVersion1Data(directory);
    const old = new DatabaseSync(path.join(directory, "cms.sqlite"));
    const schema = () => old.prepare("SELECT sql FROM sqlite_schema ORDER BY rowid").all();
    // 移行の後半で行う作業表の作成を失敗させる。
    old.exec("CREATE TABLE entries_new (x INTEGER)");
    const before = [schema(), old.prepare("SELECT * FROM history").all()];
    expect(() => open()).toThrow("already exists");
    expect([schema(), old.prepare("SELECT * FROM history").all()]).toEqual(before);
    old.exec("DROP TABLE entries_new");
    old.close();
    db = open();
    expect(find("pub-pretty")?.owner).toBe("admin");
  });

  it("新規に作ったデータと同じ構造になる", () => {
    const fresh = mkdtempSync(path.join(tmpdir(), "cms-fresh-"));
    const other = openDatabase(fresh, () => {});
    const schema = (database: Database) =>
      database
        .prepare("SELECT name, sql FROM sqlite_schema WHERE sql IS NOT NULL ORDER BY name")
        .all()
        .map(({ name, sql }) => [name, String(sql).replaceAll('"', "").replace(/\s+/g, " ")]);
    expect(schema(db)).toEqual(schema(other));
    other.close();
    rmSync(fresh, { recursive: true });
  });

  it("移行後も編集・公開・復元でき、削除済みの id は再利用されない", () => {
    const summary = find("pub-pretty");
    if (!summary) throw new Error("移行されていません");
    const fields = { name: "新", slug: "pub-pretty", body: "2", outputFormat: "pretty" };
    const forbidden = () => entries.updateEntry(db, EDITOR, summary.id, fields);
    expect(forbidden).toThrow("担当者は「admin」");
    entries.updateEntry(db, ADMIN, summary.id, { ...fields, version: "1", owner: "editor" });
    expect(entries.getPublicEntry(db, "pub-pretty")?.body).toContain("12345678901234567890");
    entries.publishEntry(db, EDITOR, summary.id, { version: "2" });
    expect(entries.getPublicEntry(db, "pub-pretty")?.body).toBe("2");
    // 移行前の時点へも戻せる。
    const [latest] = historyFor("pub-pretty");
    const creation = historyFor("pub-pretty").at(-1);
    const point = { latest: String(latest?.id) };
    const restored = entries.restoreEntry(db, EDITOR, creation?.id ?? 0, point);
    expect(restored).toMatchObject({ name: "整形して公開", version: 3, publishedVersion: 2 });

    const created = entries.createEntry(db, EDITOR, { ...fields, slug: "fresh" });
    const [deletion] = historyFor("deleted");
    expect(created.id).toBeGreaterThan(deletion?.targetId ?? 0);
  });

  it("F-OWN-7 移行前に削除されたエントリの担当者は admin とみなす", () => {
    const [deletion] = historyFor("deleted");
    const restore = (actor: number) =>
      entries.restoreEntry(db, actor, deletion?.id ?? 0, { latest: String(deletion?.id) });
    expect(() => restore(EDITOR)).toThrow("担当者は「admin」");
    expect(restore(ADMIN)).toMatchObject({ owner: "admin", publishedVersion: null, version: 2 });
  });
});
