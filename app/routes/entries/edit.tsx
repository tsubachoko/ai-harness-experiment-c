import { Link, type ShouldRevalidateFunctionArgs, useOutletContext } from "react-router";
import type { Viewer } from "../../components/app-shell.tsx";
import { ConfirmForm } from "../../components/confirm-form.tsx";
import { EntryForm } from "../../components/entry-form.tsx";
import { Timestamp } from "../../components/timestamp.tsx";
import type { Entry } from "../../domain/entry.ts";
import { can } from "../../domain/roles.ts";
import { database } from "../../server/app-database.server.ts";
import { redirectWithFlash } from "../../server/http/flash.server.ts";
import { handleSubmission, loadOrThrow, parseId } from "../../server/http/forms.server.ts";
import { sessionContext } from "../../server/http/session.server.ts";
import { deleteEntry, getEntry, updateEntry } from "../../server/services/entries.server.ts";
import type { Route } from "./+types/edit";

export function loader({ params }: Route.LoaderArgs) {
  return loadOrThrow(() => getEntry(database(), parseId(params.id)));
}

export function action({ request, params, context }: Route.ActionArgs) {
  const { user } = context.get(sessionContext);
  const id = parseId(params.id);
  return handleSubmission(request, (fields) => {
    if (fields.intent === "delete") {
      const entry = deleteEntry(database(), user.id, id, fields);
      const message = `「${entry.name}」を削除しました。変更履歴から復元できます。`;
      return redirectWithFlash("/entries", { type: "success", message });
    }
    const entry = updateEntry(database(), user.id, id, fields);
    const message = `「${entry.name}」を保存しました（version ${entry.version}）。`;
    return redirectWithFlash(`/entries/${id}`, { type: "success", message });
  });
}

/** 保存に失敗したときは読み直さない。編集中の内容と、読み込み時点の version を守る（F-ENTRY-3）。 */
export function shouldRevalidate({
  actionStatus,
  defaultShouldRevalidate,
}: ShouldRevalidateFunctionArgs) {
  return actionStatus !== undefined && actionStatus >= 400 ? false : defaultShouldRevalidate;
}

export default function EditEntry({ loaderData: entry, actionData }: Route.ComponentProps) {
  const { role } = useOutletContext<Viewer>();
  const canWrite = can(role, "entry:write");
  const wasDelete = actionData?.values.intent === "delete";
  return (
    <>
      <title>{`${entry.name} | JSON CMS`}</title>
      <div className="heading">
        <h1>{entry.name}</h1>
        <Link to={`/entries/${entry.id}/history`} className="button" data-testid="entry-history">
          変更履歴
        </Link>
        {canWrite && (
          <ConfirmForm
            message={`「${entry.name}」を削除します。一覧と公開エンドポイントから消えます（変更履歴には残ります）。よろしいですか？`}
            fields={{ intent: "delete", version: entry.version }}
            testId="entry-delete"
            className="danger"
          >
            削除
          </ConfirmForm>
        )}
      </div>
      <EntryMeta entry={entry} />
      <EntryForm
        key={`${entry.id}:${entry.version}`}
        entry={entry}
        submitted={wasDelete ? undefined : actionData?.values}
        failure={actionData?.failure}
        readOnly={!canWrite}
        conflictHelp={
          <p>
            入力内容はこの画面に残っています。
            <a href={`/entries/${entry.id}`} target="_blank" rel="noreferrer">
              最新の内容を新しいタブで開く
            </a>
          </p>
        }
      />
      <p>
        <Link to="/entries">一覧へ戻る</Link>
      </p>
    </>
  );
}

function EntryMeta({ entry }: { entry: Entry }) {
  const path = `/api/public/${entry.slug}`;
  return (
    <dl className="meta">
      <dt>version</dt>
      <dd>{entry.version}</dd>
      <dt>作成</dt>
      <dd>
        <Timestamp value={entry.createdAt} />
      </dd>
      <dt>更新</dt>
      <dd>
        <Timestamp value={entry.updatedAt} />（{entry.updatedBy}）
      </dd>
      <dt>公開 URL</dt>
      <dd>{entry.published ? <a href={path}>{path}</a> : "非公開"}</dd>
    </dl>
  );
}
