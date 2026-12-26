import { type FieldErrors, validationError } from "./errors.ts";

/** フォームから届いた未検証の値。項目が無ければ undefined。 */
export type RawFields = Record<string, string | undefined>;

export function characterCount(text: string): number {
  let count = 0;
  for (const _ of text) count++;
  return count;
}

/** 未検証の値を読み、誤りを項目ごとに集める。 */
export class FieldReader {
  readonly errors: FieldErrors = {};
  readonly #raw: RawFields;

  constructor(raw: RawFields) {
    this.#raw = raw;
  }

  text(field: string): string {
    return (this.#raw[field] ?? "").replace(/\r\n?/g, "\n");
  }

  fail(field: string, reason: string): void {
    this.errors[field] ??= reason;
  }

  boolean(field: string): boolean {
    const value = this.#raw[field] ?? "";
    if (["on", "true", "1"].includes(value)) return true;
    if (!["", "off", "false", "0"].includes(value)) this.fail(field, "ON / OFF で指定してください");
    return false;
  }

  choice<T extends string>(field: string, options: readonly T[]): T {
    const value = this.#raw[field];
    const match = options.find((option) => option === value);
    if (match === undefined) this.fail(field, `${options.join(" / ")} から選んでください`);
    return match ?? (options[0] as T);
  }

  /** 競合検出に使う、画面を読み込んだ時点の版番号。 */
  revision(field: string): number {
    const value = this.#raw[field] ?? "";
    if (!/^\d{1,15}$/.test(value)) {
      this.fail(field, "読み込み時点の版が不明です。画面を読み込み直してください");
      return -1;
    }
    return Number(value);
  }

  throwIfInvalid(): void {
    if (Object.keys(this.errors).length > 0) throw validationError(this.errors);
  }
}
