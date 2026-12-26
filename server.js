import { createServer } from "node:http";
import path from "node:path";
import sirv from "sirv";

// 本番ビルドだけを動かす。React は読み込み時にこの値で実装を選ぶため、React に依存する
// モジュールは必ずこの行より後で動的に import する。
process.env.NODE_ENV = "production";

const port = Number(process.env.PORT || 3000);
const root = import.meta.dirname;

// 想定外の例外が 1 つ起きても、他の利用者への応答は続ける。
process.on("uncaughtException", (error) => console.error("[uncaughtException]", error));
process.on("unhandledRejection", (reason) => console.error("[unhandledRejection]", reason));

/** `%` の後が不正な URL は、どの画面にも対応しない。 */
function isDecodable(url) {
  try {
    decodeURIComponent(url);
    return true;
  } catch {
    return false;
  }
}

try {
  const { createRequestListener } = await import("@react-router/node");
  // 読み込みと同時にデータの初期化も行われる（app/entry.server.tsx）。
  const build = await import(path.join(root, "build/server/index.js"));
  const serveStatic = sirv(path.join(root, "build/client"), {
    setHeaders(res, pathname) {
      res.setHeader("X-Content-Type-Options", "nosniff");
      if (pathname.startsWith("/assets/"))
        res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
    },
  });
  const handleRequest = createRequestListener({ build, mode: "production" });

  const server = createServer((req, res) => {
    if (!isDecodable(req.url ?? "/")) {
      res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("URL の形式が正しくありません。");
      return;
    }
    serveStatic(req, res, () => {
      handleRequest(req, res);
    });
  });
  server.on("error", (error) => {
    console.error(`起動できません: ${error.message}`);
    process.exit(1);
  });
  server.listen(port, () => console.log(`http://localhost:${port}`));

  for (const signal of ["SIGINT", "SIGTERM"])
    process.once(signal, () => {
      server.close(() => process.exit(0));
      server.closeIdleConnections();
      setTimeout(() => process.exit(0), 3000).unref();
    });
} catch (error) {
  console.error("起動に失敗しました:", error);
  process.exit(1);
}
