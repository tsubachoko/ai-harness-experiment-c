import { createContext, createCookie, type MiddlewareFunction, redirect } from "react-router";
import type { User } from "../../domain/user.ts";
import { database } from "../app-database.server.ts";
import { SESSION_LIFETIME_SECONDS } from "../config.server.ts";
import { findSessionUser, hashToken, login, logout } from "../services/sessions.server.ts";
import { redirectWithFlash } from "./flash.server.ts";

const cookie = createCookie("cms_session", { httpOnly: true, sameSite: "lax", path: "/" });

async function readToken(request: Request): Promise<string | undefined> {
  const token: unknown = await cookie.parse(request.headers.get("Cookie"));
  return typeof token === "string" ? token : undefined;
}

export interface CurrentSession {
  user: User;
  tokenHash: string;
}

export const sessionContext = createContext<CurrentSession>();

/** 保護された画面の入口。有効なセッションがなければログイン画面へ誘導する（F-AUTH-1）。 */
export const requireLogin: MiddlewareFunction<Response> = async ({ request, url, context }) => {
  const token = await readToken(request);
  const user = token === undefined ? undefined : findSessionUser(database(), token);
  if (token !== undefined && user) {
    context.set(sessionContext, { user, tokenHash: hashToken(token) });
    return;
  }
  const loginUrl = `/login?${new URLSearchParams({ redirectTo: url.pathname + url.search })}`;
  if (token === undefined) throw redirect(loginUrl);
  const message = "セッションが無効になりました。もう一度ログインしてください。";
  const clear = await cookie.serialize("", { maxAge: 0 });
  throw await redirectWithFlash(loginUrl, { type: "error", message }, clear);
};

export async function isLoggedIn(request: Request): Promise<boolean> {
  const token = await readToken(request);
  return token !== undefined && findSessionUser(database(), token) !== undefined;
}

/** 外部サイトへ飛ばされないよう、同じサイト内のパスだけを受け付ける。 */
export function safeRedirectTarget(target: string | null): string {
  const base = "http://internal.invalid";
  if (!target?.startsWith("/") || !URL.canParse(target, base)) return "/entries";
  const url = new URL(target, base);
  return url.origin === base ? url.pathname + url.search : "/entries";
}

export async function startSession(
  username: string,
  password: string,
  target: string,
): Promise<Response> {
  const token = await login(database(), username, password);
  const setCookie = await cookie.serialize(token, { maxAge: SESSION_LIFETIME_SECONDS });
  return redirect(target, { headers: { "Set-Cookie": setCookie } });
}

export async function endSession(request: Request): Promise<Response> {
  const token = await readToken(request);
  if (token !== undefined) logout(database(), token);
  const clear = await cookie.serialize("", { maxAge: 0 });
  return redirectWithFlash("/login", { type: "success", message: "ログアウトしました。" }, clear);
}
