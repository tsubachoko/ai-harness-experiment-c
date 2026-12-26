import { type ReactNode, useCallback, useEffect, useRef } from "react";
import { Form, useSearchParams, useSubmit } from "react-router";

const TYPING_PAUSE_MS = 200;

function currentQuery(form: HTMLFormElement): string {
  const entries = [...new FormData(form)].filter(([, value]) => value !== "");
  return new URLSearchParams(entries as [string, string][]).toString();
}

/** URL の条件をフォームへ写す。 */
function fillForm(form: HTMLFormElement, params: URLSearchParams): void {
  for (const control of form.elements)
    if (control instanceof HTMLInputElement && control.type === "checkbox")
      control.checked = params.has(control.name);
    else if (control instanceof HTMLInputElement || control instanceof HTMLSelectElement)
      control.value = params.get(control.name) ?? "";
}

/** 入力に応じて URL の検索条件を更新する絞り込みフォーム。Enter でも送信できる。 */
export function FilterForm({ label, children }: { label: string; children: ReactNode }) {
  const form = useRef<HTMLFormElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  /** このフォームが最後に反映した条件。未設定なら、まだ画面が動き出したばかり。 */
  const applied = useRef<string>(undefined);
  const submit = useSubmit();
  const [params] = useSearchParams();

  const apply = useCallback(() => {
    clearTimeout(timer.current);
    if (!form.current) return;
    applied.current = currentQuery(form.current);
    submit(applied.current, { replace: true, preventScrollReset: true });
  }, [submit]);

  useEffect(() => {
    if (!form.current) return;
    const conditions = new URLSearchParams(params);
    conditions.delete("page");
    const query = conditions.toString();
    if (applied.current === undefined) {
      // スクリプトが動き出す前に入力された条件も取りこぼさない。
      applied.current = query;
      if (currentQuery(form.current) !== query) apply();
    } else if (applied.current !== query) {
      // ナビゲーションや「戻る」で条件が変わったら、入力欄を URL に合わせる。
      clearTimeout(timer.current);
      applied.current = query;
      fillForm(form.current, params);
    }
  }, [params, apply]);

  useEffect(() => () => clearTimeout(timer.current), []);

  return (
    <Form
      ref={form}
      role="search"
      aria-label={label}
      className="filters"
      onSubmit={(event) => {
        event.preventDefault();
        apply();
      }}
      onChange={() => {
        clearTimeout(timer.current);
        timer.current = setTimeout(apply, TYPING_PAUSE_MS);
      }}
    >
      {children}
    </Form>
  );
}
