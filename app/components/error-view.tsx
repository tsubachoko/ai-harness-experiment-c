import { isRouteErrorResponse, Link } from "react-router";
import { ErrorMessage } from "./messages.tsx";

function describe(error: unknown): { title: string; message: string } {
  if (!isRouteErrorResponse(error))
    return {
      title: "エラーが発生しました",
      message: "処理中に問題が発生しました。再読み込みしても直らない場合は時間をおいてください。",
    };
  const message = typeof error.data?.message === "string" ? error.data.message : undefined;
  if (error.status === 404)
    return { title: "見つかりません", message: message ?? "ページが見つかりません。" };
  if (error.status === 403)
    return { title: "権限がありません", message: message ?? "この操作を行う権限がありません。" };
  return { title: `エラー ${error.status}`, message: message ?? "要求を処理できませんでした。" };
}

export function ErrorView({ error }: { error: unknown }) {
  const { title, message } = describe(error);
  return (
    <>
      <title>{`${title} | JSON CMS`}</title>
      <h1>{title}</h1>
      <ErrorMessage>{message}</ErrorMessage>
      <p>
        <Link to="/entries">エントリ一覧へ戻る</Link>
      </p>
    </>
  );
}
