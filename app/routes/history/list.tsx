import { useOutletContext } from "react-router";
import type { Viewer } from "../../components/app-shell.tsx";
import { SelectField, TextField } from "../../components/fields.tsx";
import { FilterForm } from "../../components/filter-form.tsx";
import { HistoryList } from "../../components/history-list.tsx";
import { FailureMessage } from "../../components/messages.tsx";
import { Pagination } from "../../components/pagination.tsx";
import { TARGET_TYPES, type TargetType } from "../../domain/history.ts";
import { can } from "../../domain/roles.ts";
import { database } from "../../server/app-database.server.ts";
import { HISTORY_PER_PAGE } from "../../server/config.server.ts";
import { parsePage } from "../../server/http/forms.server.ts";
import { listHistory } from "../../server/services/history.server.ts";
import { restoreAction } from "../restore-action.ts";
import { reloadAlways, submitSafely } from "../submission.ts";
import type { Route } from "./+types/list";

const TYPE_OPTIONS = [
  { value: "", label: "すべて" },
  ...Object.entries(TARGET_TYPES).map(([value, label]) => ({ value, label })),
];

export function loader({ url }: Route.LoaderArgs) {
  const text = (name: string) => url.searchParams.get(name)?.trim() ?? "";
  const targetType = Object.hasOwn(TARGET_TYPES, text("type"))
    ? (text("type") as TargetType)
    : undefined;
  const filter = {
    targetType,
    targetId: undefined,
    targetKey: text("target"),
    actor: text("actor"),
  };
  const page = parsePage(url, HISTORY_PER_PAGE);
  const { items, total, actors } = listHistory(database(), filter, page);
  return { items, page: { ...page, total }, actors, filter };
}

export const action = restoreAction;

export const clientAction = submitSafely;

export const shouldRevalidate = reloadAlways;

export default function History({ loaderData, actionData }: Route.ComponentProps) {
  const { items, page, actors, filter } = loaderData;
  const { role } = useOutletContext<Viewer>();
  const actorOptions = [
    { value: "", label: "すべて" },
    ...actors.map((actor) => ({ value: actor, label: actor })),
  ];
  return (
    <>
      <title>変更履歴 | JSON CMS</title>
      <h1>変更履歴</h1>
      <FailureMessage failure={actionData?.failure} />
      <FilterForm label="変更履歴の絞り込み">
        <SelectField
          name="type"
          label="対象の種別"
          testId="history-type-filter"
          options={TYPE_OPTIONS}
          defaultValue={filter.targetType ?? ""}
        />
        <TextField
          name="target"
          type="search"
          label="対象の識別子（slug・ユーザー名、完全一致）"
          testId="history-target-filter"
          defaultValue={filter.targetKey}
        />
        <SelectField
          name="actor"
          label="操作者"
          testId="history-actor-filter"
          options={actorOptions}
          defaultValue={filter.actor}
        />
      </FilterForm>
      <HistoryList items={items} canRestore={can(role, "entry:write")} />
      <Pagination page={page} />
    </>
  );
}
