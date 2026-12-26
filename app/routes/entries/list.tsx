import { Link, useOutletContext } from "react-router";
import type { Viewer } from "../../components/app-shell.tsx";
import { SelectField, TextField } from "../../components/fields.tsx";
import { FilterForm } from "../../components/filter-form.tsx";
import { Pagination } from "../../components/pagination.tsx";
import { Timestamp } from "../../components/timestamp.tsx";
import type { EntrySummary } from "../../domain/entry.ts";
import { can } from "../../domain/roles.ts";
import { database } from "../../server/app-database.server.ts";
import { ENTRIES_PER_PAGE } from "../../server/config.server.ts";
import { parsePage } from "../../server/http/forms.server.ts";
import { listEntries } from "../../server/services/entries.server.ts";
import type { Route } from "./+types/list";

const STATUS_OPTIONS = [
  { value: "", label: "すべて" },
  { value: "public", label: "公開のみ" },
  { value: "private", label: "非公開のみ" },
];

export function loader({ url }: Route.LoaderArgs) {
  const query = url.searchParams.get("q")?.trim() ?? "";
  const status = url.searchParams.get("status") ?? "";
  const published = status === "public" ? true : status === "private" ? false : undefined;
  const page = parsePage(url, ENTRIES_PER_PAGE);
  const { items, total } = listEntries(database(), { query, published }, page);
  return { items, page: { ...page, total }, query, status, filtered: query !== "" || !!status };
}

export default function EntryList({ loaderData }: Route.ComponentProps) {
  const { items, page, query, status, filtered } = loaderData;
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
          name="status"
          label="公開状態"
          testId="entry-status-filter"
          options={STATUS_OPTIONS}
          defaultValue={status}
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
            <th scope="col">更新日時</th>
            <th scope="col">更新者</th>
          </tr>
        </thead>
        <tbody>
          {items.map((entry) => (
            <tr key={entry.id} data-testid="entry-row" data-slug={entry.slug}>
              <td>
                <Link to={`/entries/${entry.id}`}>{entry.name}</Link>
              </td>
              <td>
                <code>{entry.slug}</code>
              </td>
              <td>
                <span className={`badge ${entry.published ? "public" : "private"}`}>
                  {entry.published ? "公開" : "非公開"}
                </span>
              </td>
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
