import { Link, useOutletContext } from "react-router";
import type { Viewer } from "../../components/app-shell.tsx";
import { ConfirmForm } from "../../components/confirm-form.tsx";
import { EntryForm, OwnerField } from "../../components/entry-form.tsx";
import { PublicationPanel } from "../../components/publication-panel.tsx";
import { Timestamp } from "../../components/timestamp.tsx";
import { type Entry, publicStateOf } from "../../domain/entry.ts";
import type { RawFields } from "../../domain/fields.ts";
import { can, canChangeEntry } from "../../domain/roles.ts";
import { database } from "../../server/app-database.server.ts";
import { redirectWithFlash } from "../../server/http/flash.server.ts";
import { handleSubmission, loadOrThrow, parseId } from "../../server/http/forms.server.ts";
import { sessionContext } from "../../server/http/session.server.ts";
import {
  deleteEntry,
  getEntry,
  listOwnerCandidates,
  publishEntry,
  unpublishEntry,
  updateEntry,
} from "../../server/services/entries.server.ts";
import { reloadAfterSuccess, submitSafely } from "../submission.ts";
import type { Route } from "./+types/edit";

export function loader({ params, context }: Route.LoaderArgs) {
  const { user } = context.get(sessionContext);
  const entry = loadOrThrow(() => getEntry(database(), parseId(params.id)));
  const canAssign = can(user.role, "entry:manage");
  return { entry, ownerCandidates: canAssign ? listOwnerCandidates(database()) : null };
}

/** 編集画面の操作を実行し、遷移先と結果の文言を返す。 */
function perform(userId: number, id: number, fields: RawFields): [path: string, message: string] {
  const here = `/entries/${id}`;
  switch (fields.intent) {
    case "delete": {
      const { name } = deleteEntry(database(), userId, id, fields);
      return ["/entries", `「${name}」を削除しました。変更履歴から復元できます。`];
    }
    case "publish": {
      const { name, publishedVersion } = publishEntry(database(), userId, id, fields);
      return [here, `「${name}」の version ${publishedVersion} を公開しました。`];
    }
    case "unpublish": {
      const { name } = unpublishEntry(database(), userId, id);
      return [here, `「${name}」を非公開にしました。`];
    }
    default: {
      const entry = updateEntry(database(), userId, id, fields);
      const saved = `「${entry.name}」を保存しました（version ${entry.version}）。`;
      if (publicStateOf(entry) !== "stale") return [here, saved];
      return [here, `${saved}配信中の本文は version ${entry.publishedVersion} のままです。`];
    }
  }
}

export function action({ request, params, context }: Route.ActionArgs) {
  const { user } = context.get(sessionContext);
  return handleSubmission(request, (fields) => {
    const [path, message] = perform(user.id, parseId(params.id), fields);
    return redirectWithFlash(path, { type: "success", message });
  });
}

export const clientAction = submitSafely;

export const shouldRevalidate = reloadAfterSuccess;

export default function EditEntry({ loaderData, actionData }: Route.ComponentProps) {
  const { entry, ownerCandidates } = loaderData;
  const viewer = useOutletContext<Viewer>();
  const canChange = canChangeEntry(viewer, entry.owner);
  // 保存以外の操作が拒否されたときの送信値には、フォームの内容が含まれない。
  const submitted = actionData?.values?.intent ? undefined : actionData?.values;
  const failure = actionData?.failure;
  return (
    <>
      <title>{`${entry.name} | JSON CMS`}</title>
      <div className="heading">
        <h1>{entry.name}</h1>
        <Link to={`/entries/${entry.id}/history`} className="button" data-testid="entry-history">
          変更履歴
        </Link>
        {canChange && (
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
      {!canChange && can(viewer.role, "entry:write") && (
        <p className="hint">
          閲覧のみできます。このエントリの担当者は「{entry.owner}」です。変更できるのは担当者本人と
          admin だけです。
        </p>
      )}
      <PublicationPanel entry={entry} canChange={canChange} />
      <EntryForm
        key={`${entry.id}:${entry.version}`}
        entry={entry}
        submitted={submitted}
        failure={failure}
        readOnly={!canChange}
        ownerField={
          ownerCandidates && (
            <OwnerField
              key={entry.owner}
              owner={entry.owner}
              candidates={ownerCandidates}
              submitted={submitted}
              error={failure?.fieldErrors.owner}
            />
          )
        }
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
  return (
    <dl className="meta">
      <dt>version</dt>
      <dd>{entry.version}</dd>
      <dt>担当者</dt>
      <dd>{entry.owner}</dd>
      <dt>作成</dt>
      <dd>
        <Timestamp value={entry.createdAt} />
      </dd>
      <dt>更新</dt>
      <dd>
        <Timestamp value={entry.updatedAt} />（{entry.updatedBy}）
      </dd>
    </dl>
  );
}
