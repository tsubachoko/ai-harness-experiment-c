import { Link } from "react-router";
import { EntryForm } from "../../components/entry-form.tsx";
import { ENTRY_DEFAULTS } from "../../domain/entry.ts";
import { database } from "../../server/app-database.server.ts";
import { redirectWithFlash } from "../../server/http/flash.server.ts";
import { handleSubmission, loadOrThrow } from "../../server/http/forms.server.ts";
import { sessionContext } from "../../server/http/session.server.ts";
import { authorize } from "../../server/services/authorization.server.ts";
import { createEntry } from "../../server/services/entries.server.ts";
import { submitSafely } from "../submission.ts";
import type { Route } from "./+types/new";

export function loader({ context }: Route.LoaderArgs) {
  const { user } = context.get(sessionContext);
  loadOrThrow(() => authorize(database(), user.id, "entry:write"));
  return null;
}

export function action({ request, context }: Route.ActionArgs) {
  const { user } = context.get(sessionContext);
  return handleSubmission(request, (fields) => {
    const { outputFormat } = ENTRY_DEFAULTS;
    const entry = createEntry(database(), user.id, { outputFormat, ...fields });
    const message = `「${entry.name}」を作成しました。`;
    return redirectWithFlash(`/entries/${entry.id}`, { type: "success", message });
  });
}

export const clientAction = submitSafely;

export default function NewEntry({ actionData }: Route.ComponentProps) {
  return (
    <>
      <title>エントリの作成 | JSON CMS</title>
      <h1>エントリの作成</h1>
      <EntryForm
        entry={ENTRY_DEFAULTS}
        submitted={actionData?.values}
        failure={actionData?.failure}
      />
      <p>
        <Link to="/entries">一覧へ戻る</Link>
      </p>
    </>
  );
}
