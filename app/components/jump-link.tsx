import type { ReactNode } from "react";

/**
 * 同じ画面の要素へ焦点を移すリンク。
 * 通常の `#id` への移動はルーターの画面遷移として扱われ、表示中のエラーが消えるため使わない。
 */
export function JumpLink({
  to,
  className,
  children,
}: {
  to: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <a
      href={`#${to}`}
      className={className}
      onClick={(event) => {
        event.preventDefault();
        document.getElementById(to)?.focus();
      }}
    >
      {children}
    </a>
  );
}
