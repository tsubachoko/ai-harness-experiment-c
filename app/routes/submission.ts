/** フォームを持つ画面に共通の、ブラウザ側での送信の扱い。 */
import { data, type ShouldRevalidateFunctionArgs } from "react-router";
import type { FailedSubmission } from "../domain/errors.ts";

const UNREACHABLE = 503;

/**
 * 各画面の clientAction。サーバーに接続できないとき、エラー画面に差し替えず
 * 入力中のフォームを残したまま理由を示す（ST-5, N-5）。
 */
export async function submitSafely({
  serverAction,
}: {
  serverAction: () => Promise<FailedSubmission>;
}): Promise<FailedSubmission | ReturnType<typeof data<FailedSubmission>>> {
  try {
    return await serverAction();
  } catch (error) {
    // fetch は接続の失敗を TypeError で知らせる。リダイレクトなどはそのまま伝える。
    if (!(error instanceof TypeError)) throw error;
    const message =
      "サーバーに接続できないため、処理できたか確認できません。入力内容は残っています。時間をおいてもう一度お試しください。";
    return data<FailedSubmission>(
      { failure: { code: "internal", message, fieldErrors: {} } },
      { status: UNREACHABLE },
    );
  }
}

/** 編集画面用: 失敗したら読み直さず、入力内容と読み込み時点の version を守る（F-ENTRY-3）。 */
export function reloadAfterSuccess({
  actionStatus,
  defaultShouldRevalidate,
}: ShouldRevalidateFunctionArgs): boolean {
  return actionStatus !== undefined && actionStatus >= 400 ? false : defaultShouldRevalidate;
}

/** 履歴画面用: 復元を拒否されても一覧を最新にし、そのまま再試行できるようにする。 */
export function reloadAlways({ actionStatus }: ShouldRevalidateFunctionArgs): boolean {
  return actionStatus !== UNREACHABLE;
}
