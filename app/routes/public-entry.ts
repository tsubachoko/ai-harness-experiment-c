import { renderPublicBody } from "../domain/entry.ts";
import { database } from "../server/app-database.server.ts";
import { entityTagOf, matchesEntityTag } from "../server/http/etag.server.ts";
import { streamText } from "../server/http/stream.server.ts";
import { getPublicEntry } from "../server/services/entries.server.ts";
import type { Route } from "./+types/public-entry";

const NOT_FOUND_HEADERS = {
  "Content-Type": "application/json",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
};

/** 公開 JSON の配信（変更書 2.1、5 章）。非公開と不存在は区別できない同じ応答にする（SE-5）。 */
export function loader({ params, request }: Route.LoaderArgs) {
  const entry = getPublicEntry(database(), params["*"]);
  if (!entry)
    return new Response('{"error":"Not Found"}', { status: 404, headers: NOT_FOUND_HEADERS });
  const tag = entityTagOf(entry);
  // no-cache: 保存してよいが、使う前に毎回 ETag で確かめさせる。
  const headers = { ETag: tag, "Cache-Control": "no-cache" };
  if (matchesEntityTag(request.headers.get("If-None-Match"), tag))
    return new Response(null, { status: 304, headers });
  return new Response(streamText(renderPublicBody(entry)), {
    headers: { ...NOT_FOUND_HEADERS, ...headers },
  });
}
