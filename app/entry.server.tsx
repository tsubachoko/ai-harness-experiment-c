import { randomBytes } from "node:crypto";
import { PassThrough } from "node:stream";
import { createReadableStreamFromReadable } from "@react-router/node";
import { renderToPipeableStream } from "react-dom/server";
import {
  type EntryContext,
  type HandleErrorFunction,
  isRouteErrorResponse,
  ServerRouter,
} from "react-router";
import { database } from "./server/app-database.server.ts";
import { logError } from "./server/logger.server.ts";

// サーバーが待ち受けを始める前にデータを開き、必要なら初期化する。
database();

const RENDER_TIMEOUT_MS = 5_000;

function setCommonHeaders(headers: Headers): void {
  headers.set("Cache-Control", "no-store");
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "same-origin");
}

function contentSecurityPolicy(nonce: string): string {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}'`,
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}

export default function handleRequest(
  request: Request,
  status: number,
  headers: Headers,
  context: EntryContext,
): Promise<Response> | Response {
  setCommonHeaders(headers);
  headers.set("Content-Type", "text/html; charset=utf-8");
  const nonce = randomBytes(16).toString("base64");
  // 開発サーバーは nonce なしのスクリプトを差し込むため、本番のみ有効にする。
  if (import.meta.env.PROD) headers.set("Content-Security-Policy", contentSecurityPolicy(nonce));
  if (request.method === "HEAD") return new Response(null, { status, headers });

  return new Promise((resolve, reject) => {
    const { pipe, abort } = renderToPipeableStream(
      <ServerRouter context={context} url={request.url} nonce={nonce} />,
      {
        nonce,
        onAllReady() {
          clearTimeout(timer);
          const body = new PassThrough();
          resolve(new Response(createReadableStreamFromReadable(body), { status, headers }));
          pipe(body);
        },
        onShellError: reject,
        onError: (error) => logError("render", error),
      },
    );
    const timer = setTimeout(abort, RENDER_TIMEOUT_MS);
  });
}

export function handleDataRequest(response: Response): Response {
  setCommonHeaders(response.headers);
  return response;
}

export const handleError: HandleErrorFunction = (error, { request }) => {
  // 存在しない URL や許可しないメソッドは利用者側の誤りであり、サーバーの異常ではない。
  if (isRouteErrorResponse(error) && error.status < 500) return;
  if (!request.signal.aborted)
    logError(`${request.method} ${new URL(request.url).pathname}`, error);
};
