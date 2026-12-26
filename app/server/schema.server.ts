/** データベースの構造と、旧い版からの移行。 */

import { LEGACY_OWNER } from "../domain/constraints.ts";

/** 現在の構造の版。PRAGMA user_version に記録する。 */
export const SCHEMA_VERSION = 2;

/** 移行も使う。構造を変えるときは、それまでの定義を MIGRATE_1_TO_2 の側に写して残すこと。 */
const entriesTable = (name: string) => `
CREATE TABLE ${name} (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL,
  published_version INTEGER CHECK (published_version BETWEEN 1 AND version),
  owner TEXT NOT NULL REFERENCES users (username),
  output_format TEXT NOT NULL,
  output_envelope INTEGER NOT NULL CHECK (output_envelope IN (0, 1)),
  version INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  body TEXT NOT NULL
) STRICT;`;

const ENTRIES_INDEX = "CREATE INDEX entries_updated ON entries (updated_at DESC);";

export const SCHEMA = `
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

${entriesTable("entries")}
${ENTRIES_INDEX}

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

/**
 * 版 1 → 2（仕様変更 1、N-7）。公開設定を publishedVersion に置き換え、担当者を admin とする。
 *
 * 履歴は書き換えず、変わった属性を「移行」として 1 件ずつ追記するので、移行後も履歴の適用結果は
 * 現在の状態と一致する（F-HIST-6）。削除済みのエントリには現在の状態がないため、何も追記しない。
 */
const MIGRATE_1_TO_2 = `
INSERT INTO history (at, actor, target_type, target_id, target_key, previous_key, action, version)
  SELECT strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), '(system)', 'entry', id, slug, NULL, 'migrate', version
  FROM entries ORDER BY id;
INSERT INTO history_changes (history_id, attribute, before_value, after_value)
  SELECT h.id, 'published', iif(e.published, 'true', 'false'), NULL
  FROM history h JOIN entries e ON e.id = h.target_id WHERE h.action = 'migrate';
INSERT INTO history_changes (history_id, attribute, before_value, after_value)
  SELECT h.id, 'publishedVersion', NULL, e.version
  FROM history h JOIN entries e ON e.id = h.target_id WHERE h.action = 'migrate' AND e.published;
INSERT INTO history_changes (history_id, attribute, before_value, after_value)
  SELECT id, 'owner', NULL, '${LEGACY_OWNER}' FROM history WHERE action = 'migrate';
${entriesTable("entries_new")}
INSERT INTO entries_new (id, name, slug, description, published_version, owner, output_format,
    output_envelope, version, created_at, updated_at, updated_by, body)
  SELECT id, name, slug, description, iif(published, version, NULL), '${LEGACY_OWNER}', output_format,
    output_envelope, version, created_at, updated_at, updated_by, body
  FROM entries;
-- 削除済みエントリの id を再び使うと履歴が混ざるため、採番の続きを引き継ぐ。
DELETE FROM sqlite_sequence WHERE name = 'entries_new';
INSERT INTO sqlite_sequence (name, seq)
  SELECT 'entries_new', seq FROM sqlite_sequence WHERE name = 'entries';
DROP TABLE entries;
ALTER TABLE entries_new RENAME TO entries;
${ENTRIES_INDEX}
`;

/** 版 n のデータを n + 1 にする SQL。一度配布したものは変更しない。 */
export const MIGRATIONS: Readonly<Record<number, string>> = { 1: MIGRATE_1_TO_2 };
