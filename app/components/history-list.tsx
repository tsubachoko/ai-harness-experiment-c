import { Link } from "react-router";
import type { HistoryRecord } from "../domain/history.ts";
import { attributeLabel, type Change, HISTORY_ACTIONS, TARGET_TYPES } from "../domain/history.ts";
import { ConfirmForm } from "./confirm-form.tsx";
import { Timestamp } from "./timestamp.tsx";

export interface HistoryView extends HistoryRecord {
  changes: (Change & { truncated: boolean })[];
  latest: number;
}

export function HistoryList({ items, canRestore }: { items: HistoryView[]; canRestore: boolean }) {
  return (
    <div data-testid="history-list">
      {items.length === 0 && <p className="empty">該当する変更履歴はありません。</p>}
      <ul className="history">
        {items.map((item) => (
          <HistoryRow key={item.id} item={item} canRestore={canRestore} />
        ))}
      </ul>
    </div>
  );
}

function HistoryRow({ item, canRestore }: { item: HistoryView; canRestore: boolean }) {
  return (
    <li className="panel" data-testid="history-row">
      <HistoryHeading item={item} />
      <div className="history-actions">
        <details>
          <summary>詳細（{item.changes.length} 項目）</summary>
          <ChangeTable item={item} />
          <Link to={`/history/${item.id}`}>全文を表示</Link>
        </details>
        <RestoreButton item={item} canRestore={canRestore} />
      </div>
    </li>
  );
}

export function HistoryHeading({ item }: { item: HistoryView }) {
  const target = item.targetType === "entry" ? `/entries/${item.targetId}/history` : undefined;
  const key = (
    <>
      {item.previousKey && `${item.previousKey} → `}
      {item.targetKey}
    </>
  );
  return (
    <p className="history-heading">
      <Timestamp value={item.at} />
      <span>
        操作者: <strong>{item.actor}</strong>
      </span>
      <span>
        {TARGET_TYPES[item.targetType]}: {target ? <Link to={target}>{key}</Link> : key}
      </span>
      <strong className={`badge ${item.action}`}>{HISTORY_ACTIONS[item.action]}</strong>
      {item.version !== null && <span>version {item.version}</span>}
    </p>
  );
}

export function RestoreButton({ item, canRestore }: { item: HistoryView; canRestore: boolean }) {
  if (!canRestore || item.targetType !== "entry") return null;
  return (
    <ConfirmForm
      message={`「${item.targetKey}」を version ${item.version}（${HISTORY_ACTIONS[item.action]}）の時点の内容に戻します。名前・説明・本文・出力設定が新しい version として保存されます。よろしいですか？`}
      fields={{ historyId: item.id, latest: item.latest }}
      testId="history-restore"
    >
      この時点に復元
    </ConfirmForm>
  );
}

function Value({ value, truncated }: { value: string | null; truncated: boolean }) {
  if (value === null) return <span className="hint">（なし）</span>;
  if (value === "") return <span className="hint">（空）</span>;
  return (
    <pre>
      {value}
      {truncated && "…（省略）"}
    </pre>
  );
}

export function ChangeTable({ item }: { item: HistoryView }) {
  if (item.action === "password_change") return <p>パスワードの値は記録していません。</p>;
  if (item.changes.length === 0) return <p>値の変更はありません。</p>;
  return (
    <div className="scroll">
      <table>
        <thead>
          <tr>
            <th scope="col">項目</th>
            <th scope="col">変更前</th>
            <th scope="col">変更後</th>
          </tr>
        </thead>
        <tbody>
          {item.changes.map((change) => (
            <tr key={change.attribute}>
              <th scope="row">{attributeLabel(item.targetType, change.attribute)}</th>
              <td>
                <Value value={change.before} truncated={change.truncated} />
              </td>
              <td>
                <Value value={change.after} truncated={change.truncated} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
