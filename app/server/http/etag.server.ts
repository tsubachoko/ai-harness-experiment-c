import { createHash } from "node:crypto";
import type { PublicEntry } from "../../domain/entry.ts";

/**
 * 公開エンドポイントの ETag（F-API-1）。応答本文は PublicEntry だけから決まるので、その全項目から作る。
 * 整形後の本文は非常に大きくなりうるため、応答そのものは読まない。
 * version も含むので、公開版を更新すれば、たとえ本文が同じでも変わる（F-API-4）。
 */
export function entityTagOf(entry: PublicEntry): string {
  const { slug, version, updatedAt, body, outputFormat, outputEnvelope } = entry;
  const source = JSON.stringify([slug, version, updatedAt, outputFormat, outputEnvelope]);
  const digest = createHash("sha256").update(source).update(body).digest("base64url");
  return `"${digest}"`;
}

/** If-None-Match が tag に一致するか。複数の値、弱い比較（W/）、* に対応する（RFC 9110 13.1.2）。 */
export function matchesEntityTag(header: string | null, tag: string): boolean {
  if (header === null) return false;
  if (header.trim() === "*") return true;
  return header.match(/"[^"]*"/g)?.includes(tag) ?? false;
}
