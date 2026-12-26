import { Link } from "react-router";
import { UserForm } from "../../components/user-form.tsx";
import { database } from "../../server/app-database.server.ts";
import { redirectWithFlash } from "../../server/http/flash.server.ts";
import { handleSubmission, loadOrThrow } from "../../server/http/forms.server.ts";
import { sessionContext } from "../../server/http/session.server.ts";
import { authorize } from "../../server/services/authorization.server.ts";
import { createUser } from "../../server/services/users.server.ts";
import { submitSafely } from "../submission.ts";
import type { Route } from "./+types/new";

export function loader({ context }: Route.LoaderArgs) {
  const { user } = context.get(sessionContext);
  loadOrThrow(() => authorize(database(), user.id, "user:manage"));
  return null;
}

export function action({ request, context }: Route.ActionArgs) {
  const { user } = context.get(sessionContext);
  return handleSubmission(request, async (fields) => {
    const created = await createUser(database(), user.id, fields);
    const message = `ユーザー ${created.username} を作成しました。`;
    return redirectWithFlash("/users", { type: "success", message });
  });
}

export const clientAction = submitSafely;

export default function NewUser({ actionData }: Route.ComponentProps) {
  return (
    <>
      <title>ユーザーの作成 | JSON CMS</title>
      <h1>ユーザーの作成</h1>
      <UserForm submitted={actionData?.values} failure={actionData?.failure} />
      <p>
        <Link to="/users">一覧へ戻る</Link>
      </p>
    </>
  );
}
