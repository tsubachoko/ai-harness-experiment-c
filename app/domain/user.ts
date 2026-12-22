import { USER_LIMITS } from "./constraints.ts";
import { characterCount, FieldReader, type RawFields } from "./fields.ts";
import { ROLES, type Role } from "./roles.ts";

export interface User {
  id: number;
  username: string;
  role: Role;
  active: boolean;
  version: number;
  createdAt: string;
}

export interface NewUser {
  username: string;
  password: string;
  role: Role;
  active: boolean;
}

export interface UserChange {
  role: Role;
  active: boolean;
  /** 空欄なら変更しない。 */
  password: string | undefined;
  version: number;
}

export const USERNAME_RULE = "英小文字・数字・アンダースコアの 3〜32 文字で入力してください";
export const PASSWORD_RULE = `${USER_LIMITS.passwordMin}〜${USER_LIMITS.passwordMax} 文字で入力してください`;

function checkPassword(fields: FieldReader, password: string): void {
  const length = characterCount(password);
  if (length < USER_LIMITS.passwordMin || length > USER_LIMITS.passwordMax)
    fields.fail("password", PASSWORD_RULE);
}

export function parseNewUser(
  raw: RawFields,
  isUsernameTaken: (username: string) => boolean = () => false,
): NewUser {
  const fields = new FieldReader(raw);
  const username = fields.text("username");
  if (username === "") fields.fail("username", "必須です");
  else if (!USER_LIMITS.usernamePattern.test(username)) fields.fail("username", USERNAME_RULE);
  else if (isUsernameTaken(username))
    fields.fail("username", `「${username}」は既に使われています（重複）`);

  const password = raw.password ?? "";
  if (password === "") fields.fail("password", "必須です");
  else checkPassword(fields, password);

  const user = {
    username,
    password,
    role: fields.choice("role", ROLES),
    active: fields.boolean("active"),
  };
  fields.throwIfInvalid();
  return user;
}

export function parseUserChange(raw: RawFields, username: string): UserChange {
  const fields = new FieldReader(raw);
  if (raw.username !== undefined && raw.username !== username)
    fields.fail("username", "作成後は変更できません");
  const password = raw.password || undefined;
  if (password !== undefined) checkPassword(fields, password);
  const change = {
    role: fields.choice("role", ROLES),
    active: fields.boolean("active"),
    password,
    version: fields.revision("version"),
  };
  fields.throwIfInvalid();
  return change;
}
