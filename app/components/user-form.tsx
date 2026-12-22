import type { ReactNode } from "react";
import { Form, useNavigation } from "react-router";
import type { Failure } from "../domain/errors.ts";
import type { RawFields } from "../domain/fields.ts";
import { ROLES } from "../domain/roles.ts";
import { PASSWORD_RULE, USERNAME_RULE, type User } from "../domain/user.ts";
import { CheckboxField, SelectField, TextField } from "./fields.tsx";
import { FailureMessage } from "./messages.tsx";
import { useHydrated } from "./use-hydrated.ts";

const LABELS: Record<string, string> = {
  username: "ユーザー名",
  password: "パスワード",
  role: "ロール",
  active: "有効",
  version: "version",
};
const ROLE_OPTIONS = ROLES.map((role) => ({ value: role, label: role }));

interface UserFormProps {
  /** 既存ユーザーの編集なら渡す。 */
  user?: User;
  submitted?: RawFields | undefined;
  failure?: Failure | undefined;
  note?: ReactNode;
}

export function UserForm({ user, submitted, failure, note }: UserFormProps) {
  const hydrated = useHydrated();
  const submitting = useNavigation().state !== "idle";
  const errors = failure?.fieldErrors;
  const active = submitted ? Boolean(submitted.active) : (user?.active ?? true);

  const confirmDeactivation = (event: React.FormEvent<HTMLFormElement>) => {
    const willBeActive = new FormData(event.currentTarget).has("active");
    if (!user?.active || willBeActive) return;
    const message = `${user.username} を無効化します。ログイン中の場合は直ちにログアウトされ、以後ログインできません。よろしいですか？`;
    if (!window.confirm(message)) event.preventDefault();
  };

  return (
    <>
      <FailureMessage failure={failure} labels={LABELS} />
      <Form
        method="post"
        noValidate
        autoComplete="off"
        className="panel"
        onSubmit={confirmDeactivation}
      >
        {user && <input type="hidden" name="version" value={submitted?.version ?? user.version} />}
        <TextField
          name="username"
          label="ユーザー名"
          testId="user-username"
          hint={user ? "作成後は変更できません" : USERNAME_RULE}
          error={errors?.username}
          defaultValue={submitted?.username ?? user?.username}
          readOnly={user !== undefined}
          spellCheck={false}
        />
        <TextField
          name="password"
          type="password"
          label={user ? "新しいパスワード" : "パスワード"}
          testId="user-password"
          hint={user ? `変更しない場合は空欄。${PASSWORD_RULE}` : PASSWORD_RULE}
          error={errors?.password}
          autoComplete="new-password"
        />
        <SelectField
          name="role"
          label="ロール"
          testId="user-role"
          options={ROLE_OPTIONS}
          error={errors?.role}
          defaultValue={submitted?.role ?? user?.role ?? "viewer"}
        />
        <CheckboxField
          name="active"
          label="有効"
          testId="user-active"
          hint="無効にすると、ログイン中のセッションも直ちに失効します"
          error={errors?.active}
          defaultChecked={active}
        />
        {note}
        <button
          type="submit"
          className="primary"
          data-testid="user-save"
          disabled={!hydrated || submitting}
        >
          {submitting ? "保存中…" : "保存"}
        </button>
      </Form>
    </>
  );
}
