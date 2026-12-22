/** DATA_DIR のデータが不変条件を満たすか調べる。使い方: DATA_DIR=... npm run check:data */
import { dataDirectory } from "../app/server/config.server.ts";
import { openDatabase } from "../app/server/database.server.ts";
import { findIntegrityProblems } from "../app/server/services/integrity.server.ts";

const directory = dataDirectory();
const db = openDatabase(directory, () => {
  throw new Error(`${directory} にデータがありません`);
});
const problems = findIntegrityProblems(db);
for (const problem of problems) console.error(`NG ${problem}`);
const count = (table: string) => db.prepare(`SELECT count(*) AS n FROM ${table}`).get()?.n;
console.log(
  `${directory}: エントリ ${count("entries")} 件、履歴 ${count("history")} 件、問題 ${problems.length} 件`,
);
process.exitCode = problems.length > 0 ? 1 : 0;
