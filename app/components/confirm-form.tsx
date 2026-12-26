import type { ReactNode } from "react";
import { Form, useNavigation } from "react-router";
import { useHydrated } from "./use-hydrated.ts";

/** 実行前に、何が起きるかを示して確認を取るボタン（UX-2）。 */
export function ConfirmForm({
  message,
  fields,
  testId,
  className,
  children,
}: {
  message: string;
  fields: Record<string, string | number>;
  testId: string;
  className?: string;
  children: ReactNode;
}) {
  const hydrated = useHydrated();
  const submitting = useNavigation().state !== "idle";
  return (
    <Form
      method="post"
      className="inline"
      onSubmit={(event) => {
        if (!window.confirm(message)) event.preventDefault();
      }}
    >
      {Object.entries(fields).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <button
        type="submit"
        className={className}
        data-testid={testId}
        disabled={!hydrated || submitting}
      >
        {children}
      </button>
    </Form>
  );
}
