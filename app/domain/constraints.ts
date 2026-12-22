/** 仕様 4.1 / 5.1 の制約値。検証・画面の説明文はすべてここを参照する。 */
export const ENTRY_LIMITS = {
  nameMax: 100,
  slugPattern: /^[a-z0-9]+(-[a-z0-9]+)*$/,
  slugMax: 64,
  descriptionMax: 500,
  bodyMaxBytes: 1024 * 1024,
} as const;

export const USER_LIMITS = {
  usernamePattern: /^[a-z0-9_]{3,32}$/,
  passwordMin: 8,
  passwordMax: 72,
} as const;
