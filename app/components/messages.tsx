import { type ReactNode, useEffect, useRef, useState } from "react";
import { useNavigation } from "react-router";
import type { Failure } from "../domain/errors.ts";
import type { Flash } from "../domain/flash.ts";
import { JumpLink } from "./jump-link.tsx";

export function ErrorMessage({
  children,
  focusKey,
}: {
  children: ReactNode;
  /** 値が変わるたびに、キーボードと読み上げの位置をメッセージへ移す。 */
  focusKey?: unknown;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (focusKey) ref.current?.focus();
  }, [focusKey]);
  return (
    <div ref={ref} role="alert" tabIndex={-1} className="message error" data-testid="message-error">
      {children}
    </div>
  );
}

/** 失敗の理由。どの項目がなぜ無効かを一覧にし、各項目へ移動できるようにする。 */
export function FailureMessage({
  failure,
  labels = {},
  children,
}: {
  failure: Failure | undefined;
  labels?: Record<string, string>;
  children?: ReactNode;
}) {
  if (!failure) return null;
  const errors = Object.entries(failure.fieldErrors);
  return (
    <ErrorMessage focusKey={failure}>
      <p>{failure.message}</p>
      {errors.length > 0 && (
        <ul>
          {errors.map(([field, reason]) => (
            <li key={field}>
              <JumpLink to={field}>{labels[field] ?? field}</JumpLink>: {reason}
            </li>
          ))}
        </ul>
      )}
      {children}
    </ErrorMessage>
  );
}

/** 直前の操作の結果。次の操作を始めたら消す（古い成功表示を失敗と並べない）。 */
export function FlashMessage({ flash }: { flash: Flash | null }) {
  const ref = useRef<HTMLDivElement>(null);
  const idle = useNavigation().state === "idle";
  const [dismissed, setDismissed] = useState<number>();
  const id = flash?.id;

  useEffect(() => {
    if (!idle) setDismissed(id);
  }, [idle, id]);
  useEffect(() => {
    // 保存でフォームが作り直され焦点が失われたときだけ、結果の位置から再開させる。
    if (id && document.activeElement === document.body) ref.current?.focus();
  }, [id]);

  if (!flash || flash.id === dismissed) return null;
  if (flash.type === "error") return <ErrorMessage>{flash.message}</ErrorMessage>;
  return (
    <div
      ref={ref}
      role="status"
      tabIndex={-1}
      className="message success"
      data-testid="message-success"
    >
      {flash.message}
    </div>
  );
}
