import { ENTRY_LIMITS } from "./constraints.ts";
import { characterCount, FieldReader, type RawFields } from "./fields.ts";
import { findJsonError, formatJson, OUTPUT_FORMATS, type OutputFormat } from "./json-format.ts";

/** 利用者が編集する属性（仕様 4.1）。 */
export interface EntryContent {
  name: string;
  slug: string;
  description: string;
  body: string;
  outputFormat: OutputFormat;
  outputEnvelope: boolean;
}

/** 履歴から再現できる状態（F-HIST-6）。内容に、公開と担当者を加えたもの。 */
export interface EntryState extends EntryContent {
  /** 公開版の version。null は非公開。 */
  publishedVersion: number | null;
  /** 担当者のユーザー名。 */
  owner: string;
}

export interface Entry extends EntryState {
  id: number;
  version: number;
  createdAt: string;
  updatedAt: string;
  updatedBy: string;
}

export type EntrySummary = Pick<
  Entry,
  "id" | "name" | "slug" | "publishedVersion" | "owner" | "version" | "updatedAt" | "updatedBy"
>;

/** 公開状態（変更書 3.1）。値は data-state 属性と、一覧の絞り込みの値を兼ねる。 */
export const PUBLIC_STATES = {
  unpublished: "非公開",
  published: "公開中",
  stale: "公開中・未公開の変更あり",
} as const;
export type PublicState = keyof typeof PUBLIC_STATES;

export function publicStateOf(entry: Pick<Entry, "publishedVersion" | "version">): PublicState {
  if (entry.publishedVersion === null) return "unpublished";
  return entry.publishedVersion === entry.version ? "published" : "stale";
}

export const ENTRY_DEFAULTS: EntryContent = {
  name: "",
  slug: "",
  description: "",
  body: "",
  outputFormat: "pretty",
  outputEnvelope: false,
};

/** 内容の属性の一覧。restorable は F-HIST-4 の復元対象。 */
export const ENTRY_ATTRIBUTES = {
  name: { label: "名前", kind: "text", restorable: true },
  slug: { label: "slug", kind: "text", restorable: false },
  description: { label: "説明", kind: "text", restorable: true },
  body: { label: "本文（JSON）", kind: "text", restorable: true },
  outputFormat: { label: "出力形式", kind: "text", restorable: true },
  outputEnvelope: { label: "エンベロープ", kind: "boolean", restorable: true },
} as const satisfies Record<
  keyof EntryContent,
  { label: string; kind: "text" | "boolean"; restorable: boolean }
>;

export type EntryAttribute = keyof EntryContent;
export const ENTRY_ATTRIBUTE_NAMES = Object.keys(ENTRY_ATTRIBUTES) as EntryAttribute[];

/** 内容ではない状態の属性。変わっても version は増えない。 */
export const ENTRY_STATUS_LABELS = {
  publishedVersion: "公開版の version",
  owner: "担当者",
} as const satisfies Record<Exclude<keyof EntryState, EntryAttribute>, string>;

const BODY_LIMIT_LABEL = `${ENTRY_LIMITS.bodyMaxBytes / 1024 / 1024} MB`;
export const BODY_TOO_LARGE = `${BODY_LIMIT_LABEL} 以下にしてください`;

function readName(fields: FieldReader): string {
  const name = fields.text("name").trim();
  if (name === "") fields.fail("name", "必須です");
  else if (characterCount(name) > ENTRY_LIMITS.nameMax)
    fields.fail("name", `${ENTRY_LIMITS.nameMax} 文字以下にしてください`);
  else if (/\p{Cc}/u.test(name)) fields.fail("name", "改行や制御文字は使えません");
  return name;
}

function readSlug(fields: FieldReader, isSlugTaken: (slug: string) => boolean): string {
  const slug = fields.text("slug");
  if (slug === "") fields.fail("slug", "必須です");
  else if (slug.length > ENTRY_LIMITS.slugMax)
    fields.fail("slug", `${ENTRY_LIMITS.slugMax} 文字以下にしてください`);
  else if (!ENTRY_LIMITS.slugPattern.test(slug))
    fields.fail(
      "slug",
      "形式が正しくありません。英小文字と数字を、単独のハイフンで区切ってください",
    );
  else if (isSlugTaken(slug)) fields.fail("slug", `「${slug}」は既に使われています（重複）`);
  return slug;
}

function readDescription(fields: FieldReader): string {
  const description = fields.text("description");
  if (characterCount(description) > ENTRY_LIMITS.descriptionMax)
    fields.fail("description", `${ENTRY_LIMITS.descriptionMax} 文字以下にしてください`);
  else if (/[^\P{Cc}\n\t]/u.test(description))
    fields.fail("description", "改行とタブ以外の制御文字は使えません");
  return description;
}

function readBody(fields: FieldReader): string {
  const body = fields.text("body");
  if (body.trim() === "") fields.fail("body", "必須です");
  else if (new TextEncoder().encode(body).length > ENTRY_LIMITS.bodyMaxBytes)
    fields.fail("body", BODY_TOO_LARGE);
  else {
    const error = findJsonError(body);
    if (error) fields.fail("body", error);
  }
  return body;
}

/** 未検証の値を EntryContent に変換する。誤りはすべて fields.errors に集まる。 */
export function readEntryContent(
  fields: FieldReader,
  isSlugTaken: (slug: string) => boolean,
): EntryContent {
  return {
    name: readName(fields),
    slug: readSlug(fields, isSlugTaken),
    description: readDescription(fields),
    body: readBody(fields),
    outputFormat: fields.choice("outputFormat", OUTPUT_FORMATS),
    outputEnvelope: fields.boolean("outputEnvelope"),
  };
}

export function parseEntryContent(
  raw: RawFields,
  isSlugTaken: (slug: string) => boolean = () => false,
): EntryContent {
  const fields = new FieldReader(raw);
  const content = readEntryContent(fields, isSlugTaken);
  fields.throwIfInvalid();
  return content;
}

/**
 * 配信に必要な値。slug と出力設定は現在のもの、version・updatedAt・body は公開版のもの。
 */
export type PublicEntry = Pick<
  Entry,
  "slug" | "version" | "updatedAt" | "body" | "outputFormat" | "outputEnvelope"
>;

/** 公開エンドポイントの応答本文（仕様 4.2）。 */
export function renderPublicBody(entry: PublicEntry): Generator<string> {
  if (!entry.outputEnvelope) return formatJson(entry.body, entry.outputFormat);
  const { slug, version, updatedAt } = entry;
  const meta = JSON.stringify({ slug, version, updatedAt }).slice(0, -1);
  return formatJson(`${meta},"data":${entry.body}}`, entry.outputFormat);
}
