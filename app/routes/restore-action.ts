import type { ActionFunctionArgs } from "react-router";
import { PUBLIC_STATES, publicStateOf } from "../domain/entry.ts";
import { database } from "../server/app-database.server.ts";
import { redirectWithFlash } from "../server/http/flash.server.ts";
import { handleSubmission, parseId } from "../server/http/forms.server.ts";
import { sessionContext } from "../server/http/session.server.ts";
import { restoreEntry } from "../server/services/entries.server.ts";

/** 履歴を表示する各画面に共通の復元処理（F-HIST-4）。 */
export function restoreAction({ request, context }: ActionFunctionArgs) {
  const { user } = context.get(sessionContext);
  return handleSubmission(request, (fields) => {
    const entry = restoreEntry(database(), user.id, parseId(fields.historyId), fields);
    const message = `「${entry.name}」を復元しました（version ${entry.version}、${PUBLIC_STATES[publicStateOf(entry)]}）。`;
    return redirectWithFlash(`/entries/${entry.id}`, { type: "success", message });
  });
}
