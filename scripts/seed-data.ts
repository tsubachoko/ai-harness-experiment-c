/**
 * 性能確認用のデータを作る（エントリ 500 件、履歴 5000 件）。空の DATA_DIR にだけ使える。
 * 使い方: DATA_DIR=... npm run seed:data
 */
import { dataDirectory } from "../app/server/config.server.ts";
import { openDatabase } from "../app/server/database.server.ts";
import { createEntry, publishEntry, updateEntry } from "../app/server/services/entries.server.ts";
import { seedFixedUsers } from "../app/server/services/users.server.ts";

const ENTRIES = 500;
const HISTORY = 5000;
const EDITOR_ID = 2;

const directory = dataDirectory();
const db = openDatabase(directory, seedFixedUsers);
const count = (table: string) => Number(db.prepare(`SELECT count(*) AS n FROM ${table}`).get()?.n);
if (count("entries") > 0) throw new Error(`${directory} には既にエントリがあります`);

// 途中で失敗したら作り直せばよいデータなので、書き込みごとの同期を省く。
db.exec("PRAGMA synchronous = OFF");
const input = (index: number, revision: number) => ({
  name: `エントリ ${index}`,
  slug: `entry-${index}`,
  description: `性能確認用 ${revision}`,
  body: JSON.stringify({ index, revision, items: Array.from({ length: 50 }, (_, n) => `値 ${n}`) }),
  outputFormat: "pretty",
});
const entries = Array.from({ length: ENTRIES }, (_, index) =>
  createEntry(db, EDITOR_ID, input(index, 0)),
);
for (const entry of entries.filter((_, index) => index % 2 === 0))
  publishEntry(db, EDITOR_ID, entry.id, { version: "1" });
for (let revision = 1; count("history") < HISTORY; revision++)
  for (const [index, entry] of entries.entries())
    updateEntry(db, EDITOR_ID, entry.id, { ...input(index, revision), version: String(revision) });
db.close();
