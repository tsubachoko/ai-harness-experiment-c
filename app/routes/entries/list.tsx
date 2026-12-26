import { Link, useOutletContext } from "react-router";
import type { Viewer } from "../../components/app-shell.tsx";
import { CheckboxField, SelectField, TextField } from "../../components/fields.tsx";
import { FilterForm } from "../../components/filter-form.tsx";
import { Pagination } from "../../components/pagination.tsx";
import { PublicStateBadge } from "../../components/public-state.tsx";
import { Timestamp } from "../../components/timestamp.tsx";
import {
  type EntrySummary,
  PUBLIC_STATES,
  type PublicState,
  publicStateOf,
} from "../../domain/entry.ts";
import { can } from "../../domain/roles.ts";
import { database } from "../../server/app-database.server.ts";
import { ENTRIES_PER_PAGE } from "../../server/config.server.ts";
import { parsePage } from "../../server/http/forms.server.ts";
import { sessionContext } from "../../server/http/session.server.ts";
import { listEntries } from "../../server/services/entries.server.ts";
import type { Route } from "./+types/list";

const STATE_OPTIONS = [
  { value: "", label: "すべて" },
  { value: "published", label: "公開中" },
  { value: "unpublished", label: "非公開" },
  { value: "stale", label: "未公開の変更あり" },
] satisfies { value: PublicState | ""; label: string }[];

export function loader({ url, context }: Route.LoaderArgs) {
  const { user } = context.get(sessionContext);
  const query = url.searchParams.get("q")?.trim() ?? "";
  const requested = url.searchParams.get("state") ?? "";
  const state = Object.hasOwn(PUBLIC_STATES, requested) ? (requested as PublicState) : undefined;
  const mine = url.searchParams.has("mine");
  const page = parsePage(url, ENTRIES_PER_PAGE);
  const { items, total } = listEntries(
    database(),
    { query, state, owner: mine ? user.username : undefined },
    page,
  );
  const filtered = query !== "" || state !== undefined || mine;
  return { items, page: { ...page, total }, query, state, mine, filtered };
}

export default function EntryList({ loaderData }: Route.ComponentProps) {
  const { items, page, query, state, mine, filtered } = loaderData;
  const { role } = useOutletContext<Viewer>();
  return (
    <>
      <title>エントリ一覧 | JSON CMS</title>
      <div className="heading">
        <h1>エントリ一覧</h1>
        {can(role, "entry:write") && (
          <Link to="/entries/new" className="button primary" data-testid="entry-new">
            新規作成
          </Link>
        )}
      </div>
      <FilterForm label="エントリの絞り込み">
        <TextField
          name="q"
          type="search"
          label="検索（名前・slug）"
          testId="entry-search"
          defaultValue={query}
        />
        <SelectField
          name="state"
          label="公開状態"
          testId="entry-state-filter"
          options={STATE_OPTIONS}
          defaultValue={state ?? ""}
        />
        <CheckboxField
          name="mine"
          label="自分の担当のみ"
          testId="entry-mine"
          defaultChecked={mine}
        />
      </FilterForm>
      <div data-testid="entry-list">
        {items.length > 0 ? (
          <EntryTable items={items} />
        ) : (
          <p className="empty">
            {filtered ? "条件に一致するエントリはありません。" : "エントリはまだありません。"}
          </p>
        )}
      </div>
      <Pagination page={page} />
    </>
  );
}

function EntryTable({ items }: { items: EntrySummary[] }) {
  return (
    <div className="scroll">
      <table className="linked-rows">
        <thead>
          <tr>
            <th scope="col">名前</th>
            <th scope="col">slug</th>
            <th scope="col">公開状態</th>
            <th scope="col">担当者</th>
            <th scope="col">更新日時</th>
            <th scope="col">更新者</th>
          </tr>
        </thead>
        <tbody>
          {items.map((entry) => (
            <tr
              key={entry.id}
              data-testid="entry-row"
              data-slug={entry.slug}
              data-state={publicStateOf(entry)}
              data-owner={entry.owner}
            >
              <td>
                <Link to={`/entries/${entry.id}`}>{entry.name}</Link>
              </td>
              <td>
                <code>{entry.slug}</code>
              </td>
              <td>
                <PublicStateBadge entry={entry} />
              </td>
              <td>{entry.owner}</td>
              <td>
                <Timestamp value={entry.updatedAt} />
              </td>
              <td>{entry.updatedBy}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
