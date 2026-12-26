/** 仕様 4.1 / 5.1 の制約値。検証・画面の説明文はすべてここを参照する。 */
export const ENTRY_LIMITS = {
  nameMax: 100,
  slugPattern: /^[a-z0-9]+(-[a-z0-9]+)*$/,
  slugMax: 64,
  descriptionMax: 500,
  bodyMaxBytes: 1024 * 1024,
} as const;

/** 担当者の記録がない、仕様変更 1 より前のエントリの担当者（N-7）。 */
export const LEGACY_OWNER = "admin";

export const USER_LIMITS = {
  usernamePattern: /^[a-z0-9_]{3,32}$/,
  passwordMin: 8,
  passwordMax: 72,
} as const;
