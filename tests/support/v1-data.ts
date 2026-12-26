import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const FIXTURE = path.resolve(import.meta.dirname, "../fixtures/v1");

/** 旧版のアプリが実際に作ったデータ（tests/fixtures/v1/data.sql）を directory に置く。 */
export function writeVersion1Data(directory: string): void {
  mkdirSync(directory, { recursive: true });
  const db = new DatabaseSync(path.join(directory, "cms.sqlite"));
  db.exec(readFileSync(path.join(FIXTURE, "data.sql"), "utf8"));
  db.close();
}

/** 同じデータで旧版が返した、公開エンドポイントの応答。 */
export const VERSION_1_RESPONSES: Record<string, { status: number; body: string }> = JSON.parse(
  readFileSync(path.join(FIXTURE, "public-responses.json"), "utf8"),
);
