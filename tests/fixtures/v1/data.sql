-- 仕様変更 1 より前の版（コミット 40c71a6、user_version = 1）を起動し、画面と同じ HTTP の操作で作ったデータ。
-- 移行（N-7）の検証に使う。変更しないこと。
BEGIN TRANSACTION;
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
INSERT INTO "entries" VALUES(1,'整形して公開','pub-pretty','説明
2 行目',1,'pretty',0,1,'2026-12-26T15:49:54.016Z','2026-12-26T15:49:54.016Z','editor','{ "b": 12345678901234567890, "a": [1.0, {}], "u": "あ" }');
INSERT INTO "entries" VALUES(2,'包んで公開（名前だけ変更）','pub-envelope','',1,'minified',1,3,'2026-12-26T15:49:54.022Z','2026-12-26T15:49:54.033Z','admin','{"rev":2}');
INSERT INTO "entries" VALUES(3,'下書き','draft','',0,'pretty',0,1,'2026-12-26T15:49:54.037Z','2026-12-26T15:49:54.037Z','editor','null');
INSERT INTO "entries" VALUES(4,'公開をやめた','withdrawn','',0,'pretty',0,2,'2026-12-26T15:49:54.041Z','2026-12-26T15:49:54.047Z','editor','[1]');
INSERT INTO "entries" VALUES(5,'改名','after-rename','',1,'pretty',0,2,'2026-12-26T15:49:54.052Z','2026-12-26T15:49:54.057Z','editor','"x"');
INSERT INTO "entries" VALUES(6,'復活','revived','',1,'pretty',1,3,'2026-12-26T15:49:54.061Z','2026-12-26T15:49:54.100Z','editor','{"n":1}');
INSERT INTO "entries" VALUES(7,'退職者の公開','by-former','',1,'pretty',0,1,'2026-12-26T15:49:54.201Z','2026-12-26T15:49:54.201Z','former','{}');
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
INSERT INTO "history" VALUES(1,'2026-12-26T15:49:52.458Z','(system)','user',1,'admin',NULL,'create',NULL);
INSERT INTO "history" VALUES(2,'2026-12-26T15:49:52.495Z','(system)','user',2,'editor',NULL,'create',NULL);
INSERT INTO "history" VALUES(3,'2026-12-26T15:49:52.528Z','(system)','user',3,'viewer',NULL,'create',NULL);
INSERT INTO "history" VALUES(4,'2026-12-26T15:49:54.016Z','editor','entry',1,'pub-pretty',NULL,'create',1);
INSERT INTO "history" VALUES(5,'2026-12-26T15:49:54.022Z','editor','entry',2,'pub-envelope',NULL,'create',1);
INSERT INTO "history" VALUES(6,'2026-12-26T15:49:54.028Z','editor','entry',2,'pub-envelope',NULL,'update',2);
INSERT INTO "history" VALUES(7,'2026-12-26T15:49:54.033Z','admin','entry',2,'pub-envelope',NULL,'update',3);
INSERT INTO "history" VALUES(8,'2026-12-26T15:49:54.037Z','editor','entry',3,'draft',NULL,'create',1);
INSERT INTO "history" VALUES(9,'2026-12-26T15:49:54.041Z','editor','entry',4,'withdrawn',NULL,'create',1);
INSERT INTO "history" VALUES(10,'2026-12-26T15:49:54.047Z','editor','entry',4,'withdrawn',NULL,'update',2);
INSERT INTO "history" VALUES(11,'2026-12-26T15:49:54.052Z','editor','entry',5,'before-rename',NULL,'create',1);
INSERT INTO "history" VALUES(12,'2026-12-26T15:49:54.057Z','editor','entry',5,'after-rename','before-rename','update',2);
INSERT INTO "history" VALUES(13,'2026-12-26T15:49:54.061Z','editor','entry',6,'revived',NULL,'create',1);
INSERT INTO "history" VALUES(14,'2026-12-26T15:49:54.065Z','editor','entry',6,'revived',NULL,'delete',1);
INSERT INTO "history" VALUES(15,'2026-12-26T15:49:54.097Z','editor','entry',6,'revived',NULL,'restore',2);
INSERT INTO "history" VALUES(16,'2026-12-26T15:49:54.100Z','editor','entry',6,'revived',NULL,'update',3);
INSERT INTO "history" VALUES(17,'2026-12-26T15:49:54.142Z','admin','user',4,'former',NULL,'create',NULL);
INSERT INTO "history" VALUES(18,'2026-12-26T15:49:54.201Z','former','entry',7,'by-former',NULL,'create',1);
INSERT INTO "history" VALUES(19,'2026-12-26T15:49:54.207Z','admin','user',4,'former',NULL,'deactivate',NULL);
INSERT INTO "history" VALUES(20,'2026-12-26T15:49:54.211Z','editor','entry',8,'deleted',NULL,'create',1);
INSERT INTO "history" VALUES(21,'2026-12-26T15:49:54.214Z','editor','entry',8,'deleted',NULL,'delete',1);
CREATE TABLE history_changes (
  history_id INTEGER NOT NULL REFERENCES history (id),
  attribute TEXT NOT NULL,
  before_value TEXT,
  after_value TEXT,
  UNIQUE (history_id, attribute)
) STRICT;
INSERT INTO "history_changes" VALUES(1,'role',NULL,'admin');
INSERT INTO "history_changes" VALUES(1,'active',NULL,'true');
INSERT INTO "history_changes" VALUES(2,'role',NULL,'editor');
INSERT INTO "history_changes" VALUES(2,'active',NULL,'true');
INSERT INTO "history_changes" VALUES(3,'role',NULL,'viewer');
INSERT INTO "history_changes" VALUES(3,'active',NULL,'true');
INSERT INTO "history_changes" VALUES(4,'name',NULL,'整形して公開');
INSERT INTO "history_changes" VALUES(4,'slug',NULL,'pub-pretty');
INSERT INTO "history_changes" VALUES(4,'description',NULL,'説明
2 行目');
INSERT INTO "history_changes" VALUES(4,'body',NULL,'{ "b": 12345678901234567890, "a": [1.0, {}], "u": "あ" }');
INSERT INTO "history_changes" VALUES(4,'published',NULL,'true');
INSERT INTO "history_changes" VALUES(4,'outputFormat',NULL,'pretty');
INSERT INTO "history_changes" VALUES(4,'outputEnvelope',NULL,'false');
INSERT INTO "history_changes" VALUES(5,'name',NULL,'包んで公開');
INSERT INTO "history_changes" VALUES(5,'slug',NULL,'pub-envelope');
INSERT INTO "history_changes" VALUES(5,'description',NULL,'');
INSERT INTO "history_changes" VALUES(5,'body',NULL,'{"rev":1}');
INSERT INTO "history_changes" VALUES(5,'published',NULL,'true');
INSERT INTO "history_changes" VALUES(5,'outputFormat',NULL,'minified');
INSERT INTO "history_changes" VALUES(5,'outputEnvelope',NULL,'true');
INSERT INTO "history_changes" VALUES(6,'body','{"rev":1}','{"rev":2}');
INSERT INTO "history_changes" VALUES(7,'name','包んで公開','包んで公開（名前だけ変更）');
INSERT INTO "history_changes" VALUES(8,'name',NULL,'下書き');
INSERT INTO "history_changes" VALUES(8,'slug',NULL,'draft');
INSERT INTO "history_changes" VALUES(8,'description',NULL,'');
INSERT INTO "history_changes" VALUES(8,'body',NULL,'null');
INSERT INTO "history_changes" VALUES(8,'published',NULL,'false');
INSERT INTO "history_changes" VALUES(8,'outputFormat',NULL,'pretty');
INSERT INTO "history_changes" VALUES(8,'outputEnvelope',NULL,'false');
INSERT INTO "history_changes" VALUES(9,'name',NULL,'公開をやめた');
INSERT INTO "history_changes" VALUES(9,'slug',NULL,'withdrawn');
INSERT INTO "history_changes" VALUES(9,'description',NULL,'');
INSERT INTO "history_changes" VALUES(9,'body',NULL,'[1]');
INSERT INTO "history_changes" VALUES(9,'published',NULL,'true');
INSERT INTO "history_changes" VALUES(9,'outputFormat',NULL,'pretty');
INSERT INTO "history_changes" VALUES(9,'outputEnvelope',NULL,'false');
INSERT INTO "history_changes" VALUES(10,'published','true','false');
INSERT INTO "history_changes" VALUES(11,'name',NULL,'改名');
INSERT INTO "history_changes" VALUES(11,'slug',NULL,'before-rename');
INSERT INTO "history_changes" VALUES(11,'description',NULL,'');
INSERT INTO "history_changes" VALUES(11,'body',NULL,'"x"');
INSERT INTO "history_changes" VALUES(11,'published',NULL,'true');
INSERT INTO "history_changes" VALUES(11,'outputFormat',NULL,'pretty');
INSERT INTO "history_changes" VALUES(11,'outputEnvelope',NULL,'false');
INSERT INTO "history_changes" VALUES(12,'slug','before-rename','after-rename');
INSERT INTO "history_changes" VALUES(13,'name',NULL,'復活');
INSERT INTO "history_changes" VALUES(13,'slug',NULL,'revived');
INSERT INTO "history_changes" VALUES(13,'description',NULL,'');
INSERT INTO "history_changes" VALUES(13,'body',NULL,'{"n":1}');
INSERT INTO "history_changes" VALUES(13,'published',NULL,'true');
INSERT INTO "history_changes" VALUES(13,'outputFormat',NULL,'pretty');
INSERT INTO "history_changes" VALUES(13,'outputEnvelope',NULL,'false');
INSERT INTO "history_changes" VALUES(14,'name','復活',NULL);
INSERT INTO "history_changes" VALUES(14,'slug','revived',NULL);
INSERT INTO "history_changes" VALUES(14,'description','',NULL);
INSERT INTO "history_changes" VALUES(14,'body','{"n":1}',NULL);
INSERT INTO "history_changes" VALUES(14,'published','true',NULL);
INSERT INTO "history_changes" VALUES(14,'outputFormat','pretty',NULL);
INSERT INTO "history_changes" VALUES(14,'outputEnvelope','false',NULL);
INSERT INTO "history_changes" VALUES(15,'name',NULL,'復活');
INSERT INTO "history_changes" VALUES(15,'slug',NULL,'revived');
INSERT INTO "history_changes" VALUES(15,'description',NULL,'');
INSERT INTO "history_changes" VALUES(15,'body',NULL,'{"n":1}');
INSERT INTO "history_changes" VALUES(15,'published',NULL,'false');
INSERT INTO "history_changes" VALUES(15,'outputFormat',NULL,'pretty');
INSERT INTO "history_changes" VALUES(15,'outputEnvelope',NULL,'false');
INSERT INTO "history_changes" VALUES(16,'published','false','true');
INSERT INTO "history_changes" VALUES(16,'outputEnvelope','false','true');
INSERT INTO "history_changes" VALUES(17,'role',NULL,'editor');
INSERT INTO "history_changes" VALUES(17,'active',NULL,'true');
INSERT INTO "history_changes" VALUES(18,'name',NULL,'退職者の公開');
INSERT INTO "history_changes" VALUES(18,'slug',NULL,'by-former');
INSERT INTO "history_changes" VALUES(18,'description',NULL,'');
INSERT INTO "history_changes" VALUES(18,'body',NULL,'{}');
INSERT INTO "history_changes" VALUES(18,'published',NULL,'true');
INSERT INTO "history_changes" VALUES(18,'outputFormat',NULL,'pretty');
INSERT INTO "history_changes" VALUES(18,'outputEnvelope',NULL,'false');
INSERT INTO "history_changes" VALUES(19,'active','true','false');
INSERT INTO "history_changes" VALUES(20,'name',NULL,'削除済み');
INSERT INTO "history_changes" VALUES(20,'slug',NULL,'deleted');
INSERT INTO "history_changes" VALUES(20,'description',NULL,'');
INSERT INTO "history_changes" VALUES(20,'body',NULL,'"gone"');
INSERT INTO "history_changes" VALUES(20,'published',NULL,'true');
INSERT INTO "history_changes" VALUES(20,'outputFormat',NULL,'pretty');
INSERT INTO "history_changes" VALUES(20,'outputEnvelope',NULL,'false');
INSERT INTO "history_changes" VALUES(21,'name','削除済み',NULL);
INSERT INTO "history_changes" VALUES(21,'slug','deleted',NULL);
INSERT INTO "history_changes" VALUES(21,'description','',NULL);
INSERT INTO "history_changes" VALUES(21,'body','"gone"',NULL);
INSERT INTO "history_changes" VALUES(21,'published','true',NULL);
INSERT INTO "history_changes" VALUES(21,'outputFormat','pretty',NULL);
INSERT INTO "history_changes" VALUES(21,'outputEnvelope','false',NULL);
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users (id),
  expires_at TEXT NOT NULL
) STRICT;
CREATE TABLE users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin', 'editor', 'viewer')),
  active INTEGER NOT NULL CHECK (active IN (0, 1)),
  version INTEGER NOT NULL,
  created_at TEXT NOT NULL
) STRICT;
INSERT INTO "users" VALUES(1,'admin','e2bdeec3b1aa96d9e1522c6c707d58a0:2d2ca3fdf000e5cf2612ac0593b65c176b9b5a24a94f740d7b7a636457ea9fbe','admin',1,1,'2026-12-26T15:49:52.458Z');
INSERT INTO "users" VALUES(2,'editor','5021e969be9ddff3474b52e4b9cd74f7:91636579e90eeb8466ebf570ea5974165959a1485792dc8166ab373b435ed7a4','editor',1,1,'2026-12-26T15:49:52.495Z');
INSERT INTO "users" VALUES(3,'viewer','bac63bb7eac63ae7651bb5e41872e1cc:c50e9f0f2c805722172a935fa3e1e2418c38ed171fa0becfbf620b71a3cca3c8','viewer',1,1,'2026-12-26T15:49:52.528Z');
INSERT INTO "users" VALUES(4,'former','c6261c0408af111e4f5fbb37b35b5bcb:e4bd7b50888607a540ffa73910d6cde5eb2415f936c6b0c53b979424da33993a','editor',0,2,'2026-12-26T15:49:54.142Z');
CREATE INDEX sessions_user ON sessions (user_id);
CREATE INDEX entries_updated ON entries (updated_at DESC);
CREATE INDEX history_target ON history (target_type, target_id, id);
CREATE INDEX history_target_key ON history (target_key, id);
CREATE INDEX history_previous_key ON history (previous_key, id) WHERE previous_key IS NOT NULL;
CREATE INDEX history_actor ON history (actor, id);
CREATE TRIGGER history_no_update BEFORE UPDATE ON history
  BEGIN SELECT RAISE(ABORT, 'history is append-only'); END;
CREATE TRIGGER history_no_delete BEFORE DELETE ON history
  BEGIN SELECT RAISE(ABORT, 'history is append-only'); END;
CREATE TRIGGER history_changes_no_update BEFORE UPDATE ON history_changes
  BEGIN SELECT RAISE(ABORT, 'history is append-only'); END;
CREATE TRIGGER history_changes_no_delete BEFORE DELETE ON history_changes
  BEGIN SELECT RAISE(ABORT, 'history is append-only'); END;
DELETE FROM "sqlite_sequence";
INSERT INTO "sqlite_sequence" VALUES('users',4);
INSERT INTO "sqlite_sequence" VALUES('history',21);
INSERT INTO "sqlite_sequence" VALUES('entries',8);
COMMIT;
PRAGMA user_version = 1;
