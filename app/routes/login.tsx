import { data, Form, redirect, useNavigation } from "react-router";
import { TextField } from "../components/fields.tsx";
import { FailureMessage, FlashMessage } from "../components/messages.tsx";
import { takeFlash } from "../server/http/flash.server.ts";
import { handleSubmission } from "../server/http/forms.server.ts";
import { isLoggedIn, safeRedirectTarget, startSession } from "../server/http/session.server.ts";
import type { Route } from "./+types/login";
import { submitSafely } from "./submission.ts";

export async function loader({ request, url }: Route.LoaderArgs) {
  if (await isLoggedIn(request))
    throw redirect(safeRedirectTarget(url.searchParams.get("redirectTo")));
  const { flash, headers } = await takeFlash(request);
  return data({ flash }, { headers });
}

export function action({ request, url }: Route.ActionArgs) {
  return handleSubmission(request, ({ username = "", password = "" }) =>
    startSession(username, password, safeRedirectTarget(url.searchParams.get("redirectTo"))),
  );
}

export const clientAction = submitSafely;

export default function Login({ loaderData, actionData }: Route.ComponentProps) {
  const submitting = useNavigation().state !== "idle";
  return (
    <main className="narrow">
      <title>ログイン | JSON CMS</title>
      <h1>JSON CMS</h1>
      {actionData ? (
        <FailureMessage failure={actionData.failure} />
      ) : (
        <FlashMessage flash={loaderData.flash} />
      )}
      <Form method="post" noValidate className="panel">
        <TextField
          name="username"
          label="ユーザー名"
          testId="login-username"
          autoComplete="username"
          defaultValue={actionData?.values?.username}
        />
        <TextField
          name="password"
          type="password"
          label="パスワード"
          testId="login-password"
          autoComplete="current-password"
        />
        <button type="submit" className="primary" data-testid="login-submit" disabled={submitting}>
          ログイン
        </button>
      </Form>
    </main>
  );
}
