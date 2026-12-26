import { renderPublicBody } from "../domain/entry.ts";
import { database } from "../server/app-database.server.ts";
import { streamText } from "../server/http/stream.server.ts";
import { getPublicEntry } from "../server/services/entries.server.ts";
import type { Route } from "./+types/public-entry";

const HEADERS = {
  "Content-Type": "application/json",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
};

/** 公開 JSON の配信（仕様 2.3）。非公開と不存在は区別できない同じ応答にする（SE-5）。 */
export function loader({ params }: Route.LoaderArgs) {
  const entry = getPublicEntry(database(), params["*"]);
  if (!entry) return new Response('{"error":"Not Found"}', { status: 404, headers: HEADERS });
  return new Response(streamText(renderPublicBody(entry)), { headers: HEADERS });
}
