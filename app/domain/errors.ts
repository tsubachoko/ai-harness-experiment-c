import type { RawFields } from "./fields.ts";

export type FieldErrors = Record<string, string>;

export type DomainErrorCode = "validation" | "forbidden" | "not_found" | "conflict" | "too_large";

/** 利用者に理由を示して拒否すべき失敗。message はそのまま画面に出る。 */
export class DomainError extends Error {
  readonly code: DomainErrorCode;
  readonly fieldErrors: FieldErrors;

  constructor(code: DomainErrorCode, message: string, fieldErrors: FieldErrors = {}) {
    super(message);
    this.name = "DomainError";
    this.code = code;
    this.fieldErrors = fieldErrors;
  }
}

export function validationError(fieldErrors: FieldErrors): DomainError {
  return new DomainError("validation", "入力内容に誤りがあります。", fieldErrors);
}

/** 失敗した操作について画面へ返す情報。 */
export interface Failure {
  code: DomainErrorCode | "internal";
  message: string;
  fieldErrors: FieldErrors;
}

export interface FailedSubmission {
  failure: Failure;
  /** 再入力しなくて済むように返す送信値。パスワードは含めない。 */
  values?: RawFields;
}
