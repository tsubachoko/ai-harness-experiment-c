import { describe, expect, it } from "vitest";
import type { PublicEntry } from "../../app/domain/entry.ts";
import { entityTagOf, matchesEntityTag } from "../../app/server/http/etag.server.ts";

const entry: PublicEntry = {
  slug: "a",
  version: 1,
  updatedAt: "2026-01-01T00:00:00.000Z",
  body: "{}",
  outputFormat: "pretty",
  outputEnvelope: false,
};

describe("ETag", () => {
  it("F-API-1 同じ内容なら同じ値、公開版・出力形式・エンベロープのどれが変わっても別の値", () => {
    const tag = entityTagOf(entry);
    expect(tag).toMatch(/^"[\w-]+"$/);
    expect(entityTagOf({ ...entry })).toBe(tag);
    const variants: Partial<PublicEntry>[] = [
      { slug: "b" },
      { version: 2 },
      { updatedAt: "2026-01-01T00:00:00.001Z" },
      { body: "[]" },
      { outputFormat: "minified" },
      { outputEnvelope: true },
    ];
    const tags = variants.map((patch) => entityTagOf({ ...entry, ...patch }));
    expect(new Set([tag, ...tags]).size).toBe(variants.length + 1);
  });

  it.each<[string | null, boolean]>([
    ['"x"', true],
    ['W/"x"', true],
    ['"y", "x"', true],
    ['"y",W/"x" ', true],
    ["*", true],
    [null, false],
    ["", false],
    ['"y"', false],
    ["x", false],
    ['"xx"', false],
  ])("F-API-2 If-None-Match: %s", (header, expected) => {
    expect(matchesEntityTag(header, '"x"')).toBe(expected);
  });
});
