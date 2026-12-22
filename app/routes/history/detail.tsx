import { Link, useOutletContext } from "react-router";
import type { Viewer } from "../../components/app-shell.tsx";
import { ChangeTable, HistoryHeading, RestoreButton } from "../../components/history-list.tsx";
import { FailureMessage } from "../../components/messages.tsx";
import { can } from "../../domain/roles.ts";
import { database } from "../../server/app-database.server.ts";
import { loadOrThrow, parseId } from "../../server/http/forms.server.ts";
import { getHistory } from "../../server/services/history.server.ts";
import { restoreAction } from "../restore-action.ts";
import { reloadAlways, submitSafely } from "../submission.ts";
import type { Route } from "./+types/detail";

export function loader({ params }: Route.LoaderArgs) {
  return loadOrThrow(() => getHistory(database(), parseId(params.id)));
}

export const action = restoreAction;

export const clientAction = submitSafely;

export const shouldRevalidate = reloadAlways;

export default function HistoryDetail({ loaderData: item, actionData }: Route.ComponentProps) {
  const { role } = useOutletContext<Viewer>();
  return (
    <>
      <title>変更の詳細 | JSON CMS</title>
      <h1>変更の詳細</h1>
      <FailureMessage failure={actionData?.failure} />
      <HistoryHeading item={item} />
      <ChangeTable item={item} />
      <RestoreButton item={item} canRestore={can(role, "entry:write")} />
      <p>
        <Link to="/history">変更履歴一覧へ</Link>
      </p>
    </>
  );
}
