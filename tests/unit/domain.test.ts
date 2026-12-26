import { describe, expect, it } from "vitest";
import { ENTRY_DEFAULTS, parseEntryContent, renderPublicBody } from "../../app/domain/entry.ts";
import { DomainError } from "../../app/domain/errors.ts";
import type { RawFields } from "../../app/domain/fields.ts";
import { findJsonError, formatJson, type OutputFormat } from "../../app/domain/json-format.ts";
import { canChangeEntry, canOwnEntries, type Role } from "../../app/domain/roles.ts";
import { parseNewUser, parseUserChange } from "../../app/domain/user.ts";

const format = (source: string, output: OutputFormat) => [...formatJson(source, output)].join("");

function fieldErrors(run: () => unknown): Record<string, string> {
  try {
    run();
  } catch (error) {
    if (error instanceof DomainError) return error.fieldErrors;
    throw error;
  }
  return {};
}

describe("4.2 JSON の整形", () => {
  const samples = [
    {},
    [],
    { a: {}, b: [], c: [[]], d: [{}] },
    { a: 1, b: [1, 2, { c: null }], "k:,{}[]": 'q"\\ \n' },
    [true, false, null, -1.5e10],
    '文字列 \\ " { , }',
    42,
    null,
    { nested: { deep: [[1, [2]], { x: "" }] } },
  ];

  it.each(samples)("JSON.stringify と同じ体裁になる: %j", (value) => {
    for (const source of [JSON.stringify(value), JSON.stringify(value, null, "\t \r\n")]) {
      expect(format(source, "pretty")).toBe(JSON.stringify(value, null, 2));
      expect(format(source, "minified")).toBe(JSON.stringify(value));
    }
  });

  it("値の表記・キー順・重複キーを変えない", () => {
    const source = '{ "b": 12345678901234567890, "1": 1.0, "b": 1e400, "u": "\\u3042\\/" }';
    expect(format(source, "minified")).toBe(
      '{"b":12345678901234567890,"1":1.0,"b":1e400,"u":"\\u3042\\/"}',
    );
  });

  it("極端に深い入れ子でも全体を溜め込まずに取り出せる", () => {
    const depth = 400_000;
    const source = "[".repeat(depth) + "]".repeat(depth);
    expect(format(source, "minified")).toBe(source);
    const first = formatJson(source, "pretty").next().value as string;
    expect(first.startsWith("[\n  [\n    [")).toBe(true);
  });

  it("エンベロープの形", () => {
    const entry = {
      ...ENTRY_DEFAULTS,
      slug: "a-b",
      version: 3,
      updatedAt: "2026-01-01T00:00:00.000Z",
      body: '[1, {"x": 2}]',
      outputEnvelope: true,
    };
    const expected = {
      slug: "a-b",
      version: 3,
      updatedAt: entry.updatedAt,
      data: [1, { x: 2 }],
    };
    expect([...renderPublicBody(entry)].join("")).toBe(JSON.stringify(expected, null, 2));
    expect([...renderPublicBody({ ...entry, outputFormat: "minified" })].join("")).toBe(
      JSON.stringify(expected),
    );
  });

  it("構文エラーの位置や理由を日本語で示す", () => {
    expect(findJsonError('{"a": 1}')).toBeUndefined();
    expect(findJsonError('{\n  "a": 1,\n}')).toContain("3 行 1 列");
    expect(findJsonError("[1,")).toContain("途中で終わっています");
    for (const bad of ["{a:1}", "'x'", "NaN", "[1,]", "1 2", "\ufeff{}", "undefined", "<b>"])
      expect(findJsonError(bad), bad).toContain("JSON の構文が正しくありません");
  });
});

describe("F-ENTRY-1 エントリの検証", () => {
  const valid: RawFields = {
    name: "n",
    slug: "a",
    body: "{}",
    outputFormat: "pretty",
  };
  const errorsFor = (patch: RawFields) =>
    Object.keys(fieldErrors(() => parseEntryContent({ ...valid, ...patch })));

  it("省略可能な項目には初期値が入る", () => {
    expect(parseEntryContent(valid)).toEqual({
      ...ENTRY_DEFAULTS,
      name: "n",
      slug: "a",
      body: "{}",
    });
  });

  it.each<[string, RawFields]>([
    ["name 100 文字", { name: "あ".repeat(100) }],
    ["name 絵文字 100 個", { name: "😀".repeat(100) }],
    ["slug 64 文字", { slug: "a".repeat(64) }],
    ["slug ハイフン区切り", { slug: "a1-2b-c" }],
    ["description 500 文字（改行は CRLF でも 1 文字）", { description: "\r\n".repeat(500) }],
    ["body 1 MB ちょうど", { body: `"${"a".repeat(1024 * 1024 - 2)}"` }],
    ["body プリミティブ", { body: "null" }],
  ])("受理する: %s", (_, patch) => expect(errorsFor(patch)).toEqual([]));

  it.each<[string, string, RawFields]>([
    ["name 空", "name", { name: "" }],
    ["name 空白のみ", "name", { name: " 　" }],
    ["name 欠落", "name", { name: undefined }],
    ["name 101 文字", "name", { name: "a".repeat(101) }],
    ["name に NUL", "name", { name: "a\0b" }],
    ["slug 空", "slug", { slug: "" }],
    ["slug 65 文字", "slug", { slug: "a".repeat(65) }],
    ["slug 大文字", "slug", { slug: "Abc" }],
    ["slug 先頭ハイフン", "slug", { slug: "-a" }],
    ["slug 末尾ハイフン", "slug", { slug: "a-" }],
    ["slug 連続ハイフン", "slug", { slug: "a--b" }],
    ["slug 末尾改行", "slug", { slug: "a\n" }],
    ["slug 全角", "slug", { slug: "ａ" }],
    ["description 501 文字", "description", { description: "a".repeat(501) }],
    ["description に制御文字", "description", { description: "a\u0007" }],
    ["body 空", "body", { body: " " }],
    ["body 不正", "body", { body: "{" }],
    ["body 1 MB + 1", "body", { body: `"${"a".repeat(1024 * 1024 - 1)}"` }],
    ["body は文字数でなくバイト数", "body", { body: `"${"あ".repeat(400_000)}"` }],
    ["outputFormat 不正", "outputFormat", { outputFormat: "yaml" }],
    ["outputFormat 欠落", "outputFormat", { outputFormat: undefined }],
    ["outputEnvelope 不正", "outputEnvelope", { outputEnvelope: "maybe" }],
  ])("拒否する: %s", (_, field, patch) => expect(errorsFor(patch)).toEqual([field]));

  it("誤りをまとめて返し、slug の重複も含める", () => {
    const errors = fieldErrors(() => parseEntryContent({ ...valid, name: "" }, () => true));
    expect(Object.keys(errors)).toEqual(["name", "slug"]);
    expect(errors.slug).toContain("重複");
  });
});

describe("担当者による権限", () => {
  it.each<[Role, boolean, boolean]>([
    ["admin", true, true],
    ["editor", true, false],
    ["viewer", false, false],
  ])("F-OWN-2/3/5 %s: 自分の担当 %s、他人の担当 %s", (role, own, others) => {
    const user = { username: "me", role };
    expect(canChangeEntry(user, "me")).toBe(own);
    expect(canChangeEntry(user, "other")).toBe(others);
    expect(canOwnEntries({ role, active: true })).toBe(own);
    expect(canOwnEntries({ role, active: false })).toBe(false);
  });
});

describe("5.1 ユーザーの検証", () => {
  const valid: RawFields = { username: "abc", password: "12345678", role: "viewer", active: "on" };
  const errorsFor = (patch: RawFields) =>
    Object.keys(fieldErrors(() => parseNewUser({ ...valid, ...patch })));

  it.each<[string, RawFields]>([
    ["username 32 文字", { username: "a_1".padEnd(32, "z") }],
    ["password 72 文字", { password: "p".repeat(72) }],
  ])("受理する: %s", (_, patch) => expect(errorsFor(patch)).toEqual([]));

  it.each<[string, string, RawFields]>([
    ["username 2 文字", "username", { username: "ab" }],
    ["username 33 文字", "username", { username: "a".repeat(33) }],
    ["username 大文字", "username", { username: "Abc" }],
    ["username ハイフン", "username", { username: "a-b" }],
    ["username 末尾改行", "username", { username: "abc\n" }],
    ["password 7 文字", "password", { password: "1234567" }],
    ["password 73 文字", "password", { password: "p".repeat(73) }],
    ["password 空", "password", { password: "" }],
    ["role 不正", "role", { role: "root" }],
  ])("拒否する: %s", (_, field, patch) => expect(errorsFor(patch)).toEqual([field]));

  it("変更時: password 空欄は変更なし、username の変更は拒否", () => {
    const raw = { role: "viewer", active: "on", version: "1", password: "" };
    expect(parseUserChange(raw, "abc").password).toBeUndefined();
    const errors = fieldErrors(() => parseUserChange({ ...raw, username: "xyz" }, "abc"));
    expect(Object.keys(errors)).toEqual(["username"]);
  });
});
