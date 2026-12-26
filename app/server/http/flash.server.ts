import { createCookie, redirect } from "react-router";
import type { Flash } from "../../domain/flash.ts";

const cookie = createCookie("cms_flash", {
  httpOnly: true,
  sameSite: "lax",
  path: "/",
  maxAge: 60,
});

/** 遷移先の画面で 1 度だけ示すメッセージを付けてリダイレクトする。 */
export async function redirectWithFlash(
  to: string,
  flash: Omit<Flash, "id">,
  ...setCookies: string[]
): Promise<Response> {
  const headers = new Headers();
  for (const value of setCookies) headers.append("Set-Cookie", value);
  headers.append("Set-Cookie", await cookie.serialize({ ...flash, id: Date.now() }));
  return redirect(to, { headers });
}

export async function takeFlash(
  request: Request,
): Promise<{ flash: Flash | null; headers: Record<string, string> }> {
  const flash = (await cookie.parse(request.headers.get("Cookie"))) as Flash | null;
  if (typeof flash?.message !== "string") return { flash: null, headers: {} };
  return { flash, headers: { "Set-Cookie": await cookie.serialize("", { maxAge: 0 }) } };
}
