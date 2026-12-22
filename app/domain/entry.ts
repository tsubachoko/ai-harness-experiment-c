import { ENTRY_LIMITS } from "./constraints.ts";
import { characterCount, FieldReader, type RawFields } from "./fields.ts";
import { findJsonError, formatJson, OUTPUT_FORMATS, type OutputFormat } from "./json-format.ts";

/** 利用者が編集する属性（仕様 4.1）。 */
export interface EntryContent {
  name: string;
  slug: string;
  description: string;
  body: string;
  published: boolean;
  outputFormat: OutputFormat;
  outputEnvelope: boolean;
}

export interface Entry extends EntryContent {
  id: number;
  version: number;
  createdAt: string;
  updatedAt: string;
  updatedBy: string;
}

export type EntrySummary = Pick<
  Entry,
  "id" | "name" | "slug" | "published" | "version" | "updatedAt" | "updatedBy"
>;

export const ENTRY_DEFAULTS: EntryContent = {
  name: "",
  slug: "",
  description: "",
  body: "",
  published: false,
  outputFormat: "pretty",
  outputEnvelope: false,
};

/** 履歴に記録する属性の一覧。restorable は F-HIST-4 の復元対象。 */
export const ENTRY_ATTRIBUTES = {
  name: { label: "名前", kind: "text", restorable: true },
  slug: { label: "slug", kind: "text", restorable: false },
  description: { label: "説明", kind: "text", restorable: true },
  body: { label: "本文（JSON）", kind: "text", restorable: true },
  published: { label: "公開設定", kind: "boolean", restorable: false },
  outputFormat: { label: "出力形式", kind: "text", restorable: true },
  outputEnvelope: { label: "エンベロープ", kind: "boolean", restorable: true },
} as const satisfies Record<
  keyof EntryContent,
  { label: string; kind: "text" | "boolean"; restorable: boolean }
>;

export type EntryAttribute = keyof EntryContent;
export const ENTRY_ATTRIBUTE_NAMES = Object.keys(ENTRY_ATTRIBUTES) as EntryAttribute[];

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
    published: fields.boolean("published"),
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
