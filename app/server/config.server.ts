import path from "node:path";
import type { NewUser } from "../domain/user.ts";

/** 仕様 2.4 の固定ユーザー。データが空のときだけ登録する。 */
export const FIXED_USERS: readonly NewUser[] = [
  { username: "admin", password: "admin1234", role: "admin", active: true },
  { username: "editor", password: "editor1234", role: "editor", active: true },
  { username: "viewer", password: "viewer1234", role: "viewer", active: true },
];

/** 初期登録の操作者。username に使えない文字を含むので実在の利用者と衝突しない。 */
export const SYSTEM_ACTOR = "(system)";

export const SESSION_LIFETIME_SECONDS = 7 * 24 * 60 * 60;

/** 受信する送信内容の上限。1 MB の本文が URL エンコードで 3 倍になっても収まる値。 */
export const REQUEST_MAX_BYTES = 16 * 1024 * 1024;

export const ENTRIES_PER_PAGE = 500;
export const HISTORY_PER_PAGE = 50;
/** 履歴一覧に載せる値の長さ。全文は詳細画面で示す。 */
export const HISTORY_PREVIEW_LENGTH = 300;

export function dataDirectory(): string {
  return path.resolve(process.env.DATA_DIR || "data");
}
