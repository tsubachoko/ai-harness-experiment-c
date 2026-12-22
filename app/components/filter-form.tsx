import { type ReactNode, useCallback, useEffect, useRef } from "react";
import { Form, useSearchParams, useSubmit } from "react-router";

const TYPING_PAUSE_MS = 200;

function currentQuery(form: HTMLFormElement): string {
  const entries = [...new FormData(form)].filter(([, value]) => value !== "");
  return new URLSearchParams(entries as [string, string][]).toString();
}

/** 入力に応じて URL の検索条件を更新する絞り込みフォーム。Enter でも送信できる。 */
export function FilterForm({ label, children }: { label: string; children: ReactNode }) {
  const form = useRef<HTMLFormElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const submit = useSubmit();
  const [params] = useSearchParams();

  const apply = useCallback(() => {
    clearTimeout(timer.current);
    if (form.current)
      submit(currentQuery(form.current), { replace: true, preventScrollReset: true });
  }, [submit]);

  // スクリプトが動き出す前に入力された条件も取りこぼさない。
  const initialParams = useRef(params);
  useEffect(() => {
    const applied = new URLSearchParams(initialParams.current);
    applied.delete("page");
    if (form.current && currentQuery(form.current) !== applied.toString()) apply();
    return () => clearTimeout(timer.current);
  }, [apply]);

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
