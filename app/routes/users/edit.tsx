import { Link, type ShouldRevalidateFunctionArgs } from "react-router";
import { UserForm } from "../../components/user-form.tsx";
import { database } from "../../server/app-database.server.ts";
import { redirectWithFlash } from "../../server/http/flash.server.ts";
import { handleSubmission, loadOrThrow, parseId } from "../../server/http/forms.server.ts";
import { sessionContext } from "../../server/http/session.server.ts";
import { getUser, updateUser } from "../../server/services/users.server.ts";
import type { Route } from "./+types/edit";

export function loader({ params, context }: Route.LoaderArgs) {
  const { user: actor } = context.get(sessionContext);
  const user = loadOrThrow(() => getUser(database(), actor.id, parseId(params.id)));
  return { user, isSelf: user.id === actor.id };
}

export function action({ request, params, context }: Route.ActionArgs) {
  const { user: actor, tokenHash } = context.get(sessionContext);
  const id = parseId(params.id);
  return handleSubmission(request, async (fields) => {
    const { user, changed } = await updateUser(database(), actor.id, id, fields, tokenHash);
    const message = changed
      ? `ユーザー ${user.username} を保存しました。`
      : `ユーザー ${user.username} に変更はありませんでした。`;
    return redirectWithFlash("/users", { type: "success", message });
  });
}

/** 保存に失敗したときは読み直さず、入力内容と読み込み時点の version を守る。 */
export function shouldRevalidate({
  actionStatus,
  defaultShouldRevalidate,
}: ShouldRevalidateFunctionArgs) {
  return actionStatus !== undefined && actionStatus >= 400 ? false : defaultShouldRevalidate;
}

export default function EditUser({ loaderData, actionData }: Route.ComponentProps) {
  const { user, isSelf } = loaderData;
  return (
    <>
      <title>{`${user.username} | JSON CMS`}</title>
      <h1>ユーザーの編集: {user.username}</h1>
      <UserForm
        key={`${user.id}:${user.version}`}
        user={user}
        submitted={actionData?.values}
        failure={actionData?.failure}
        note={isSelf && <p className="hint">自分自身のロール変更と無効化はできません。</p>}
      />
      <p>
        <Link to="/users">一覧へ戻る</Link>
      </p>
    </>
  );
}
