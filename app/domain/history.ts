import {
  ENTRY_ATTRIBUTE_NAMES,
  ENTRY_ATTRIBUTES,
  ENTRY_STATUS_LABELS,
  type EntryContent,
  type EntryState,
} from "./entry.ts";

export const TARGET_TYPES = { entry: "エントリ", user: "ユーザー" } as const;
export type TargetType = keyof typeof TARGET_TYPES;

export const HISTORY_ACTIONS = {
  create: "作成",
  update: "更新",
  delete: "削除",
  restore: "復元",
  publish: "公開",
  unpublish: "非公開",
  owner_change: "担当者変更",
  migrate: "移行",
  role_change: "ロール変更",
  activate: "有効化",
  deactivate: "無効化",
  password_change: "パスワード変更",
} as const;
export type HistoryAction = keyof typeof HISTORY_ACTIONS;

/** エントリの内容を保存し、version を 1 増やす操作。 */
export const CONTENT_ACTIONS = ["create", "update", "restore"] as const;

function isContentAction(action: HistoryAction): boolean {
  return (CONTENT_ACTIONS as readonly HistoryAction[]).includes(action);
}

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
  /** エントリの場合、操作後の version（内容を保存しない操作では、その時点の version）。 */
  version: number | null;
}

/** 仕様変更 1 で廃止した属性。それ以前の履歴にだけ現れる。 */
const LEGACY_PUBLISHED = "published";

const USER_ATTRIBUTE_LABELS: Record<string, string> = { role: "ロール", active: "有効" };
const ENTRY_LABELS: Record<string, string> = {
  ...Object.fromEntries(Object.entries(ENTRY_ATTRIBUTES).map(([key, { label }]) => [key, label])),
  ...ENTRY_STATUS_LABELS,
  [LEGACY_PUBLISHED]: "公開設定",
};

export function attributeLabel(targetType: TargetType, attribute: string): string {
  const labels = targetType === "user" ? USER_ATTRIBUTE_LABELS : ENTRY_LABELS;
  return labels[attribute] ?? attribute;
}

const STATE_ATTRIBUTE_NAMES = [
  ...ENTRY_ATTRIBUTE_NAMES,
  ...(Object.keys(ENTRY_STATUS_LABELS) as (keyof typeof ENTRY_STATUS_LABELS)[]),
];

function encode(state: EntryState | null, attribute: keyof EntryState): string | null {
  const value = state?.[attribute] ?? null;
  return value === null ? null : String(value);
}

/** 変更された属性だけを返す。作成（before なし）と削除（after なし）では、値のある全属性。 */
export function diffEntry(before: EntryState | null, after: EntryState | null): Change[] {
  return STATE_ATTRIBUTE_NAMES.map((attribute) => ({
    attribute,
    before: encode(before, attribute),
    after: encode(after, attribute),
  })).filter((change) => change.before !== change.after);
}

export function isSameContent(a: EntryContent, b: EntryContent): boolean {
  return ENTRY_ATTRIBUTE_NAMES.every((attribute) => a[attribute] === b[attribute]);
}

export function decodeContent(values: ReadonlyMap<string, string>): EntryContent {
  const decoded = ENTRY_ATTRIBUTE_NAMES.map((attribute) => {
    const value = values.get(attribute);
    if (value === undefined) throw new Error(`履歴に属性 ${attribute} がありません`);
    return [attribute, ENTRY_ATTRIBUTES[attribute].kind === "boolean" ? value === "true" : value];
  });
  return Object.fromEntries(decoded) as EntryContent;
}

function decodeState(values: ReadonlyMap<string, string>): EntryState {
  const owner = values.get("owner");
  if (owner === undefined) throw new Error("履歴に属性 owner がありません");
  if (values.has(LEGACY_PUBLISHED)) throw new Error("廃止された公開設定が残っています");
  const published = values.get("publishedVersion");
  const publishedVersion = published === undefined ? null : Number(published);
  return { ...decodeContent(values), publishedVersion, owner };
}

/** 履歴の時点の内容を base に重ねる。復元対象でない属性は base のまま（F-HIST-4）。 */
export function applyRestorable(base: EntryContent, past: EntryContent): EntryContent {
  const restored = ENTRY_ATTRIBUTE_NAMES.filter((name) => ENTRY_ATTRIBUTES[name].restorable).map(
    (name) => [name, past[name]],
  );
  return { ...base, ...Object.fromEntries(restored) };
}

/** 公開版について、履歴から分かること。 */
export interface ReplayedPublication {
  version: number;
  updatedAt: string;
  body: string;
}

export interface ReplayedEntry {
  state: EntryState;
  publication: ReplayedPublication | null;
  version: number;
  createdAt: string;
  updatedAt: string;
  updatedBy: string;
}

function applyChanges(
  values: Map<string, string>,
  { id, changes }: HistoryRecord & { changes: Change[] },
): void {
  for (const { attribute, before, after } of changes) {
    if ((values.get(attribute) ?? null) !== before)
      throw new Error(`履歴 #${id}: ${attribute} の変更前の値が直前の状態と一致しません`);
    if (after === null) values.delete(attribute);
    else values.set(attribute, after);
  }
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
  let publication: ReplayedPublication | null = null;
  let saved: HistoryRecord | undefined;
  let last: HistoryRecord | undefined;

  for (const record of records) {
    const publishedBefore = values.get("publishedVersion");
    applyChanges(values, record);
    const savesContent = isContentAction(record.action);
    const expected = savesContent ? version + 1 : version;
    if (record.version !== expected)
      throw new Error(`履歴 #${record.id}: version が ${expected} ではなく ${record.version} です`);
    version = expected;
    if (record.action === "create") createdAt = record.at;
    if (savesContent) saved = record;

    const published = values.get("publishedVersion");
    if (published === undefined) publication = null;
    else if (published !== publishedBefore) {
      // 公開できるのは、その時点の最新の内容だけ（F-PUB-1）。
      if (Number(published) !== version || !saved)
        throw new Error(`履歴 #${record.id}: 最新でない version ${published} が公開されました`);
      publication = { version, updatedAt: saved.at, body: values.get("body") ?? "" };
    }
    last = record;
  }

  if (!last || !saved || last.action === "delete") {
    if (values.size > 0) throw new Error("削除後に値が残っています");
    return null;
  }
  return {
    state: decodeState(values),
    publication,
    version,
    createdAt,
    updatedAt: saved.at,
    updatedBy: saved.actor,
  };
}
