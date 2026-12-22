import { globSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const spec = readFileSync("instructions/cms-spec.md", "utf8");
const read = (pattern: string) =>
  globSync(pattern)
    .map((file) => readFileSync(file, "utf8"))
    .join("\n");

/** テスト名の「F-LIST-2/3」を F-LIST-2 と F-LIST-3 に展開して集める。 */
function testedRequirements(source: string): Set<string> {
  const ids = new Set<string>();
  for (const [, title = ""] of source.matchAll(/(?:test|it|describe)\(\s*["'`]([^"'`]+)/g))
    for (const [, prefix, numbers = ""] of title.matchAll(/\b(F-[A-Z]+|N)-(\d+(?:\/\d+)*)/g))
      for (const number of numbers.split("/")) ids.add(`${prefix}-${number}`);
  return ids;
}

describe("仕様書との照合", () => {
  it("すべての要件 ID に、その ID を名前に含むテストがある", () => {
    const required = [...spec.matchAll(/^- ((?:F-[A-Z]+|N)-\d+):/gm)].map(([, id = ""]) => id);
    expect(required.length).toBeGreaterThan(30);
    const tested = testedRequirements(read("tests/**/*.ts"));
    expect(required.filter((id) => !tested.has(id))).toEqual([]);
  });

  it("2.5 のすべての data-testid が実装にある", () => {
    const table = spec.slice(spec.indexOf("### 2.5"), spec.indexOf("## 3."));
    const firstCells = [...table.matchAll(/^\| (`.+?) \|/gm)].map(([, cell = ""]) => cell);
    const ids = firstCells.flatMap((cell) => [...cell.matchAll(/`([a-z-]+)`/g)].map((m) => m[1]));
    expect(ids.length).toBeGreaterThan(30);
    const source = read("app/**/*.tsx");
    expect(ids.filter((id) => !source.includes(`"${id}"`))).toEqual([]);
  });
});
