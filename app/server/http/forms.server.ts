import { data } from "react-router";
import { BODY_TOO_LARGE } from "../../domain/entry.ts";
import { DomainError, type DomainErrorCode, type Failure } from "../../domain/errors.ts";
import type { RawFields } from "../../domain/fields.ts";
import { REQUEST_MAX_BYTES } from "../config.server.ts";
import { logError } from "../logger.server.ts";

const STATUS: Record<DomainErrorCode, number> = {
  validation: 400,
  forbidden: 403,
  not_found: 404,
  conflict: 409,
  too_large: 413,
};

/** 上限を超えた分は保持せずに読み捨てる（途中で切断するとブラウザが理由を表示できない）。 */
async function readBytes(request: Request): Promise<Buffer> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of request.body ?? []) {
    size += chunk.length;
    if (size <= REQUEST_MAX_BYTES) chunks.push(chunk);
    else chunks.length = 0;
  }
  if (size > REQUEST_MAX_BYTES)
    throw new DomainError("too_large", "送信内容が大きすぎるため保存していません。", {
      body: BODY_TOO_LARGE,
    });
  return Buffer.concat(chunks);
}

async function readForm(request: Request): Promise<RawFields> {
  const bytes = await readBytes(request);
  const headers = { "Content-Type": request.headers.get("Content-Type") ?? "" };
  let form: FormData;
  try {
    form = await new Response(new Uint8Array(bytes), { headers }).formData();
  } catch {
    throw new DomainError("validation", "フォームの形式で送信してください。");
  }
  const fields: RawFields = {};
  for (const [key, value] of form)
    if (typeof value === "string" && !Object.hasOwn(fields, key)) fields[key] = value;
  return fields;
}

export interface FailedSubmission {
  failure: Failure;
  /** 再入力しなくて済むように返す送信値。パスワードは含めない。 */
  values: RawFields;
}

/** action の共通処理。拒否も想定外の例外も、理由と入力内容を保ったまま画面へ返す。 */
export async function handleSubmission(
  request: Request,
  handle: (fields: RawFields) => Response | Promise<Response>,
) {
  let values: RawFields = {};
  const fail = (failure: Failure, status: number) =>
    data<FailedSubmission>({ failure, values: { ...values, password: undefined } }, { status });
  try {
    values = await readForm(request);
    return await handle(values);
  } catch (error) {
    if (error instanceof DomainError) {
      const { code, message, fieldErrors } = error;
      return fail({ code, message, fieldErrors }, STATUS[code]);
    }
    logError("action", error);
    const message = "サーバー内部のエラーにより処理できませんでした。もう一度お試しください。";
    return fail({ code: "internal", message, fieldErrors: {} }, 500);
  }
}

/** loader の共通処理。見つからない・権限がないことをエラー画面で示す。 */
export function loadOrThrow<T>(load: () => T): T {
  try {
    return load();
  } catch (error) {
    if (error instanceof DomainError)
      throw data({ message: error.message }, { status: STATUS[error.code] });
    throw error;
  }
}

/** URL 中の番号。番号でなければ、存在しない番号と同じく「見つからない」扱いになる 0 を返す。 */
export function parseId(param: string | undefined): number {
  return param !== undefined && /^[1-9]\d{0,14}$/.test(param) ? Number(param) : 0;
}

export function parsePage(url: URL, perPage: number) {
  const number = Math.max(1, parseId(url.searchParams.get("page") ?? "1"));
  return { number, limit: perPage, offset: (number - 1) * perPage };
}
