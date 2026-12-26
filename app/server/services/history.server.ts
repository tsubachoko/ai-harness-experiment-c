import { DomainError } from "../../domain/errors.ts";
import type { HistoryRecord } from "../../domain/history.ts";
import { HISTORY_PREVIEW_LENGTH } from "../config.server.ts";
import type { Database } from "../database.server.ts";
import type { Page } from "../repositories/entries.server.ts";
import {
  type ChangePreview,
  findHistory,
  findLatestHistory,
  type HistoryFilter,
  listActors,
  listChanges,
  searchHistory,
} from "../repositories/history.server.ts";
import { ownerOf } from "./entries.server.ts";

export interface HistoryItem extends HistoryRecord {
  changes: ChangePreview[];
  /** 同じ対象の最新の履歴番号。復元時の競合検出に使う。 */
  latest: number;
  /** 対象のエントリの担当者。復元できるかの判断に使う。ユーザーの履歴では null。 */
  owner: string | null;
}

function withDetails(db: Database, record: HistoryRecord, maxLength?: number): HistoryItem {
  return {
    ...record,
    changes: listChanges(db, record.id, maxLength),
    latest: findLatestHistory(db, record.targetType, record.targetId)?.id ?? record.id,
    owner: record.targetType === "entry" ? ownerOf(db, record.targetId) : null,
  };
}

export function listHistory(
  db: Database,
  filter: HistoryFilter,
  page: Page,
): { items: HistoryItem[]; total: number; actors: string[] } {
  const { items, total } = searchHistory(db, filter, page);
  return {
    items: items.map((record) => withDetails(db, record, HISTORY_PREVIEW_LENGTH)),
    total,
    actors: listActors(db),
  };
}

export function getHistory(db: Database, id: number): HistoryItem {
  const record = findHistory(db, id);
  if (!record) throw new DomainError("not_found", "履歴が見つかりません。");
  return withDetails(db, record);
}
