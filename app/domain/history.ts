import {
  ENTRY_ATTRIBUTE_NAMES,
  ENTRY_ATTRIBUTES,
  type EntryAttribute,
  type EntryContent,
} from "./entry.ts";

export const TARGET_TYPES = { entry: "エントリ", user: "ユーザー" } as const;
export type TargetType = keyof typeof TARGET_TYPES;

export const HISTORY_ACTIONS = {
  create: "作成",
  update: "更新",
  delete: "削除",
  restore: "復元",
  role_change: "ロール変更",
  activate: "有効化",
  deactivate: "無効化",
  password_change: "パスワード変更",
} as const;
export type HistoryAction = keyof typeof HISTORY_ACTIONS;

/** 属性 1 つの変更。値は文字列に符号化し、存在しない側（作成前・削除後）は null。 */
export interface Change {
  attribute: string;
  before: string | null;
  after: string | null;
}

export interface HistoryRecord {
  id: number;
  at: string;
  actor: string;
  targetType: TargetType;
  targetId: number;
  /** 操作後の識別子（slug または username）。 */
  targetKey: string;
  /** slug を変更した場合の変更前の識別子。 */
  previousKey: string | null;
  action: HistoryAction;
  /** エントリの場合、操作後の version（削除では削除時点の version）。 */
  version: number | null;
}

const USER_ATTRIBUTE_LABELS: Record<string, string> = { role: "ロール", active: "有効" };

export function attributeLabel(targetType: TargetType, attribute: string): string {
  if (targetType === "user") return USER_ATTRIBUTE_LABELS[attribute] ?? attribute;
  return ENTRY_ATTRIBUTES[attribute as EntryAttribute]?.label ?? attribute;
}

function encode(content: EntryContent | null, attribute: EntryAttribute): string | null {
  return content === null ? null : String(content[attribute]);
}

/** 変更された属性だけを返す。作成（before なし）と削除（after なし）では全属性。 */
export function diffEntry(before: EntryContent | null, after: EntryContent | null): Change[] {
  return ENTRY_ATTRIBUTE_NAMES.map((attribute) => ({
    attribute,
    before: encode(before, attribute),
    after: encode(after, attribute),
  })).filter((change) => change.before !== change.after);
}

export function decodeEntry(values: ReadonlyMap<string, string>): EntryContent {
  const decoded = ENTRY_ATTRIBUTE_NAMES.map((attribute) => {
    const value = values.get(attribute);
    if (value === undefined) throw new Error(`履歴に属性 ${attribute} がありません`);
    return [attribute, ENTRY_ATTRIBUTES[attribute].kind === "boolean" ? value === "true" : value];
  });
  return Object.fromEntries(decoded) as EntryContent;
}

/** 履歴の時点の内容を base に重ねる。復元対象でない属性は base のまま（F-HIST-4）。 */
export function applyRestorable(base: EntryContent, past: EntryContent): EntryContent {
  const restored = ENTRY_ATTRIBUTE_NAMES.filter((name) => ENTRY_ATTRIBUTES[name].restorable).map(
    (name) => [name, past[name]],
  );
  return { ...base, ...Object.fromEntries(restored) };
}

export interface ReplayedEntry {
  content: EntryContent;
  version: number;
  createdAt: string;
  updatedAt: string;
  updatedBy: string;
}

/**
 * 1 エントリの履歴を古い順に適用した結果を返す（F-HIST-6）。削除済みなら null。
 * 変更前の値や version が直前の状態とつながらない場合は例外を投げる。
 */
export function replayEntry(
  records: Iterable<HistoryRecord & { changes: Change[] }>,
): ReplayedEntry | null {
  const values = new Map<string, string>();
  let version = 0;
  let createdAt = "";
  let last: HistoryRecord | undefined;

  for (const record of records) {
    for (const { attribute, before, after } of record.changes) {
      if ((values.get(attribute) ?? null) !== before)
        throw new Error(`履歴 #${record.id}: ${attribute} の変更前の値が直前の状態と一致しません`);
      if (after === null) values.delete(attribute);
      else values.set(attribute, after);
    }
    const expected = record.action === "delete" ? version : version + 1;
    if (record.version !== expected)
      throw new Error(`履歴 #${record.id}: version が ${expected} ではなく ${record.version} です`);
    version = expected;
    if (record.action === "create") createdAt = record.at;
    last = record;
  }

  if (!last || last.action === "delete") {
    if (values.size > 0) throw new Error("削除後に値が残っています");
    return null;
  }
  return {
    content: decodeEntry(values),
    version,
    createdAt,
    updatedAt: last.at,
    updatedBy: last.actor,
  };
}
