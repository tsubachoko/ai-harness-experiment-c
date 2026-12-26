import { dataDirectory } from "./config.server.ts";
import { type Database, openDatabase } from "./database.server.ts";
import { seedFixedUsers } from "./services/users.server.ts";

// 開発サーバーの再読み込みで接続が増えないよう globalThis に置く。
const holder = globalThis as { cmsDatabase?: Database };

/** アプリケーション全体で共有する接続。最初の呼び出し（起動時）に初期化も行う。 */
export function database(): Database {
  holder.cmsDatabase ??= openDatabase(dataDirectory(), seedFixedUsers);
  return holder.cmsDatabase;
}
