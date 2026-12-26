import { useHydrated } from "./use-hydrated.ts";

const pad = (value: number, length = 2) => String(value).padStart(length, "0");

function formatLocal(date: Date): string {
  const day = [date.getFullYear(), pad(date.getMonth() + 1), pad(date.getDate())].join("-");
  return `${day} ${[date.getHours(), date.getMinutes(), date.getSeconds()].map((n) => pad(n)).join(":")}`;
}

/** 日時。サーバーでは UTC、表示後は利用者の地域時刻で示す（描画結果の不一致を避ける）。 */
export function Timestamp({ value }: { value: string }) {
  const hydrated = useHydrated();
  return (
    <time dateTime={value} title={value}>
      {hydrated ? formatLocal(new Date(value)) : `${value.slice(0, 19).replace("T", " ")} UTC`}
    </time>
  );
}
