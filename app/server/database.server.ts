import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

export type Database = DatabaseSync;

const SCHEMA_VERSION = 1;

const SCHEMA = `
CREATE TABLE users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin', 'editor', 'viewer')),
  active INTEGER NOT NULL CHECK (active IN (0, 1)),
  version INTEGER NOT NULL,
  created_at TEXT NOT NULL
) STRICT;

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users (id),
  expires_at TEXT NOT NULL
) STRICT;
CREATE INDEX sessions_user ON sessions (user_id);

CREATE TABLE entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL,
  published INTEGER NOT NULL CHECK (published IN (0, 1)),
  output_format TEXT NOT NULL,
  output_envelope INTEGER NOT NULL CHECK (output_envelope IN (0, 1)),
  version INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  body TEXT NOT NULL
) STRICT;
CREATE INDEX entries_updated ON entries (updated_at DESC);

CREATE TABLE history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  actor TEXT NOT NULL,
  target_type TEXT NOT NULL CHECK (target_type IN ('entry', 'user')),
  target_id INTEGER NOT NULL,
  target_key TEXT NOT NULL,
  previous_key TEXT,
  action TEXT NOT NULL,
  version INTEGER
) STRICT;
CREATE INDEX history_target ON history (target_type, target_id, id);
CREATE INDEX history_target_key ON history (target_key, id);
CREATE INDEX history_previous_key ON history (previous_key, id) WHERE previous_key IS NOT NULL;
CREATE INDEX history_actor ON history (actor, id);

CREATE TABLE history_changes (
  history_id INTEGER NOT NULL REFERENCES history (id),
  attribute TEXT NOT NULL,
  before_value TEXT,
  after_value TEXT,
  UNIQUE (history_id, attribute)
) STRICT;

CREATE TRIGGER history_no_update BEFORE UPDATE ON history
  BEGIN SELECT RAISE(ABORT, 'history is append-only'); END;
CREATE TRIGGER history_no_delete BEFORE DELETE ON history
  BEGIN SELECT RAISE(ABORT, 'history is append-only'); END;
CREATE TRIGGER history_changes_no_update BEFORE UPDATE ON history_changes
  BEGIN SELECT RAISE(ABORT, 'history is append-only'); END;
CREATE TRIGGER history_changes_no_delete BEFORE DELETE ON history_changes
  BEGIN SELECT RAISE(ABORT, 'history is append-only'); END;
`;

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

/** データベースを開き、空であればスキーマの作成と initialize を 1 トランザクションで行う。 */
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
      db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
    }
  });
  return db;
}
