import { Link, useOutletContext } from "react-router";
import type { Viewer } from "../../components/app-shell.tsx";
import { HistoryList } from "../../components/history-list.tsx";
import { FailureMessage } from "../../components/messages.tsx";
import { Pagination } from "../../components/pagination.tsx";
import { DomainError } from "../../domain/errors.ts";
import { can } from "../../domain/roles.ts";
import { database } from "../../server/app-database.server.ts";
import { HISTORY_PER_PAGE } from "../../server/config.server.ts";
import { loadOrThrow, parseId, parsePage } from "../../server/http/forms.server.ts";
import { entryExists } from "../../server/services/entries.server.ts";
import { listHistory } from "../../server/services/history.server.ts";
import { restoreAction } from "../restore-action.ts";
import { reloadAlways, submitSafely } from "../submission.ts";
import type { Route } from "./+types/history";

export function loader({ params, url }: Route.LoaderArgs) {
  const id = parseId(params.id);
  const page = parsePage(url, HISTORY_PER_PAGE);
  const filter = { targetType: "entry", targetId: id, targetKey: "", actor: "" } as const;
  const { items, total } = listHistory(database(), filter, page);
  loadOrThrow(() => {
    if (total === 0) throw new DomainError("not_found", "エントリが見つかりません。");
  });
  return { id, items, page: { ...page, total }, exists: entryExists(database(), id) };
}

export const action = restoreAction;

export const clientAction = submitSafely;

export const shouldRevalidate = reloadAlways;

export default function EntryHistory({ loaderData, actionData }: Route.ComponentProps) {
  const { id, items, page, exists } = loaderData;
  const { role } = useOutletContext<Viewer>();
  const slug = items[0]?.targetKey;
  return (
    <>
      <title>{`${slug ?? ""} の変更履歴 | JSON CMS`}</title>
      <h1>{slug} の変更履歴</h1>
      <p>
        {exists ? (
          <Link to={`/entries/${id}`}>エントリへ戻る</Link>
        ) : (
          "このエントリは削除されています。復元すると非公開の状態で戻ります。"
        )}
      </p>
      <FailureMessage failure={actionData?.failure} />
      <HistoryList items={items} canRestore={can(role, "entry:write")} />
      <Pagination page={page} />
    </>
  );
}
