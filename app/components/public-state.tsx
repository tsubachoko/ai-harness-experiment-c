import { type Entry, PUBLIC_STATES, publicStateOf } from "../domain/entry.ts";

/** 公開状態の表示。一覧と編集画面で同じ文言・同じ見た目にする（UX-4）。 */
export function PublicStateBadge({
  entry,
}: {
  entry: Pick<Entry, "publishedVersion" | "version">;
}) {
  const state = publicStateOf(entry);
  return (
    <span className={`badge ${state}`} data-testid="entry-public-state" data-state={state}>
      {PUBLIC_STATES[state]}
    </span>
  );
}
