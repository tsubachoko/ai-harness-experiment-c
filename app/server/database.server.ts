import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { MIGRATIONS, SCHEMA, SCHEMA_VERSION } from "./schema.server.ts";

export type Database = DatabaseSync;

/** すべて成功するか、すべて取り消されるかのどちらか。work は同期処理に限る。 */
export function transaction<T>(db: Database, work: () => T): T {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = work();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    if (db.isTransaction) db.exec("ROLLBACK");
    throw error;
  }
}

function configure(db: Database): void {
  // synchronous=FULL: 応答を返した操作は、直後にプロセスが強制終了されても失われない（N-1）。
  db.exec(`
    PRAGMA busy_timeout = 5000;
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = FULL;
    PRAGMA foreign_keys = ON;
  `);
  // SQLite の LIKE は ASCII しか大文字小文字を同一視しないため、JavaScript の規則で比べる。
  db.function("contains_ignoring_case", { deterministic: true }, (text, query) =>
    String(text).toLowerCase().includes(String(query).toLowerCase()) ? 1 : 0,
  );
}

function schemaVersion(db: Database): number {
  return Number(db.prepare("PRAGMA user_version").get()?.user_version);
}

function migrate(db: Database, from: number): void {
  for (let version = from; version < SCHEMA_VERSION; version++) {
    const sql = MIGRATIONS[version];
    if (sql === undefined) throw new Error(`版 ${version} のデータの移行方法がありません`);
    db.exec(sql);
  }
}

/**
 * データベースを開く。空ならスキーマの作成と initialize を、旧い版なら移行を行う。
 * どちらも 1 トランザクションなので、途中で強制終了しても次の起動でやり直せる。
 */
export function openDatabase(directory: string, initialize: (db: Database) => void): Database {
  mkdirSync(directory, { recursive: true });
  const db = new DatabaseSync(path.join(directory, "cms.sqlite"));
  configure(db);
  transaction(db, () => {
    const current = schemaVersion(db);
    if (current > SCHEMA_VERSION) throw new Error("新しい版のアプリケーションで作られたデータです");
    if (current === 0) {
      db.exec(SCHEMA);
      initialize(db);
    } else migrate(db, current);
    if (current !== SCHEMA_VERSION) db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
  });
  return db;
}
