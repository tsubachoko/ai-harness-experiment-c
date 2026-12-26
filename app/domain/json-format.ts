export const OUTPUT_FORMATS = ["pretty", "minified"] as const;
export type OutputFormat = (typeof OUTPUT_FORMATS)[number];

const INDENT = "  ";
const CHUNK_LENGTH = 64 * 1024;

const QUOTE = 0x22;
const BACKSLASH = 0x5c;

function isWhitespace(code: number): boolean {
  return code === 0x20 || code === 0x0a || code === 0x0d || code === 0x09;
}

function skipWhitespace(source: string, from: number): number {
  let index = from;
  while (isWhitespace(source.charCodeAt(index))) index++;
  return index;
}

function endOfString(source: string, start: number): number {
  let index = start + 1;
  while (source.charCodeAt(index) !== QUOTE) {
    index += source.charCodeAt(index) === BACKSLASH ? 2 : 1;
  }
  return index + 1;
}

function endOfLiteral(source: string, start: number): number {
  let index = start + 1;
  while (index < source.length && !/[\s,\]}]/.test(source.charAt(index))) index++;
  return index;
}

/**
 * 構文的に正しい JSON の空白だけを組み替える。
 *
 * JSON.parse → stringify では大きな整数・`1.0`・キー順・重複キーが変わるため、値には触れない。
 * 深い入れ子を整形すると出力は入力の何千倍にもなりうるので、全体を保持せず分割して返す。
 */
export function* formatJson(source: string, format: OutputFormat): Generator<string> {
  const pretty = format === "pretty";
  const newline = (depth: number) => (pretty ? `\n${INDENT.repeat(depth)}` : "");
  let depth = 0;
  let out = "";
  let index = skipWhitespace(source, 0);

  while (index < source.length) {
    const char = source.charAt(index);
    let next = index + 1;
    if (char === "{" || char === "[") {
      const inner = skipWhitespace(source, next);
      const closing = source.charAt(inner);
      if (closing === "}" || closing === "]") {
        out += char + closing;
        next = inner + 1;
      } else {
        depth++;
        out += char + newline(depth);
      }
    } else if (char === "}" || char === "]") {
      depth--;
      out += newline(depth) + char;
    } else if (char === ",") {
      out += char + newline(depth);
    } else if (char === ":") {
      out += pretty ? ": " : ":";
    } else {
      next = char === '"' ? endOfString(source, index) : endOfLiteral(source, index);
      out += source.slice(index, next);
    }
    if (out.length >= CHUNK_LENGTH) {
      yield out;
      out = "";
    }
    index = skipWhitespace(source, next);
  }
  if (out) yield out;
}

function locate(source: string, position: number): string {
  const before = source.slice(0, position).split("\n");
  return `${before.length} 行 ${(before.at(-1)?.length ?? 0) + 1} 列付近`;
}

/** JSON として正しければ undefined、誤りなら利用者向けの理由を返す。 */
export function findJsonError(source: string): string | undefined {
  try {
    JSON.parse(source);
    return undefined;
  } catch (error) {
    const detail = error instanceof Error ? error.message : "";
    const position = /at position (\d+)/.exec(detail)?.[1];
    if (position !== undefined) {
      return `JSON の構文が正しくありません（${locate(source, Number(position))}）`;
    }
    if (detail.includes("end of JSON input")) {
      return "JSON の構文が正しくありません（途中で終わっています）";
    }
    const token = /^Unexpected token '(.+?)'/su.exec(detail)?.[1];
    return `JSON の構文が正しくありません${token ? `（予期しない文字: ${token}）` : ""}`;
  }
}
