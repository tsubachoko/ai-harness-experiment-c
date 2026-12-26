import type { APIRequestContext } from "@playwright/test";
import { createEntry, expect, login, loginDirectly, save, test } from "./fixtures.ts";

/** 画面を通さない直接リクエストの検証（F-AUTH-5, N-4, ST-3, SE-1, SE-5）。 */

const noRedirect = { maxRedirects: 0 };
const validEntry = { name: "x", body: "{}", outputFormat: "pretty" };

test("書き込みはロールごとにサーバーが拒否する", async ({ page, slug, playwright, baseURL }) => {
  await login(page, "editor");
  await createEntry(page, { slug });
  const entryUrl = new URL(page.url()).pathname;
  await page.goto(`${entryUrl}/history`);
  const field = (name: string) =>
    page.locator(`[data-testid="history-row"] input[name="${name}"]`).inputValue();
  const restore = { historyId: await field("historyId"), latest: await field("latest") };
  const entryWrites: [string, Record<string, string>][] = [
    ["/entries/new", { ...validEntry, slug: `${slug}-new` }],
    [entryUrl, { ...validEntry, slug, version: "1" }],
    [entryUrl, { intent: "delete", version: "1" }],
    [entryUrl, { intent: "publish", version: "1" }],
    [entryUrl, { intent: "unpublish", version: "1" }],
    [`${entryUrl}/history`, restore],
    ["/history", restore],
    [`/history/${restore.historyId}`, restore],
  ];
  const userWrites: [string, Record<string, string>][] = [
    ["/users/new", { username: "intruder", password: "password1", role: "admin", active: "on" }],
    ["/users/3", { role: "admin", active: "on", version: "1" }],
  ];

  const attempt = async (
    request: APIRequestContext,
    writes: typeof entryWrites,
    suffix: string,
  ) => {
    const statuses: number[] = [];
    for (const [path, form] of writes) {
      const response = await request.post(path + suffix, { form, ...noRedirect });
      statuses.push(response.status());
    }
    return statuses;
  };
  const viewer = await playwright.request.newContext({ baseURL: baseURL ?? "" });
  await loginDirectly(viewer, "viewer");
  const editor = await playwright.request.newContext({ baseURL: baseURL ?? "" });
  await loginDirectly(editor, "editor");
  const anonymous = await playwright.request.newContext({ baseURL: baseURL ?? "" });

  for (const suffix of ["", ".data"]) {
    const all = [...entryWrites, ...userWrites];
    expect(await attempt(viewer, all, suffix)).toEqual(all.map(() => 403));
    expect(await attempt(editor, userWrites, suffix)).toEqual([403, 403]);
    const redirected = suffix ? 202 : 302;
    expect(await attempt(anonymous, all, suffix)).toEqual(all.map(() => redirected));
  }
  const unread = await anonymous.get("/entries.data?_routes=routes/entries/list", noRedirect);
  expect(await unread.text()).not.toContain(slug);

  await page.goto(`${entryUrl}/history`);
  await expect(page.getByTestId("history-row")).toHaveCount(1);
  for (const context of [viewer, editor, anonymous]) await context.dispose();
});

test("N-4 不正な送信に 5xx を返さず、理由を返す", async ({ request, slug }) => {
  await loginDirectly(request, "admin");
  const cases: [string, Parameters<APIRequestContext["post"]>[1], number][] = [
    ["空の送信", {}, 400],
    ["JSON の送信", { data: { name: "x" } }, 400],
    ["壊れた multipart", { headers: { "Content-Type": "multipart/form-data" }, data: "x" }, 400],
    ["全項目なし", { form: {} }, 400],
    ["不正な列挙値", { form: { ...validEntry, slug, outputFormat: "__proto__" } }, 400],
    ["不正な真偽値", { form: { ...validEntry, slug, outputEnvelope: "yes?" } }, 400],
    ["制御文字", { form: { ...validEntry, slug, name: "a\0b" } }, 400],
    ["長大な slug", { form: { ...validEntry, slug: "a-".repeat(50_000) } }, 400],
    [
      "項目がファイル",
      { multipart: { name: { name: "f", mimeType: "a/b", buffer: Buffer.from("x") } } },
      400,
    ],
    ["深い入れ子の壊れた JSON", { form: { ...validEntry, slug, body: "[".repeat(500_000) } }, 400],
  ];
  for (const [label, options, status] of cases) {
    const response = await request.post("/entries/new", { ...options, ...noRedirect });
    expect(response.status(), label).toBe(status);
    const text = await response.text();
    expect(text, label).toContain("message-error");
    expect(text, label).not.toMatch(/node_modules|\/home\/|cms\.sqlite|at .+\.js/);
  }
});

test("存在しない・壊れた URL は 404 になり、画面から戻れる", async ({ page }) => {
  await login(page, "admin");
  for (const path of [
    "/entries/999999",
    "/entries/abc",
    "/entries/-1",
    "/entries/99999999999999999999",
    "/entries/999999/history",
    "/history/999999",
    "/users/999999",
    "/nope",
  ]) {
    const response = await page.goto(path);
    expect(response?.status(), path).toBe(404);
    await expect(page.getByTestId("message-error")).toBeVisible();
    await page.getByRole("link", { name: "エントリ一覧へ戻る" }).click();
    await expect(page.getByTestId("entry-list")).toBeVisible();
  }
  for (const path of ["/%E0%A4%A", "/api/public/%", "/entries?q=%ZZ"])
    expect((await page.request.get(path)).status(), path).toBe(400);
  for (const path of ["/entries?page=abc", "/entries?page=999", "/history?type=x&page=-1"])
    expect((await page.goto(path))?.status(), path).toBe(200);
});

test("SE-5 非公開と不存在は区別できない", async ({ page, slug, request }) => {
  await login(page, "editor");
  await createEntry(page, { slug });
  const describe = async (path: string, method = "GET") => {
    const response = await request.fetch(path, { method });
    const { date, ...headers } = response.headers();
    expect(date).toBeTruthy();
    return { status: response.status(), headers, body: await response.text() };
  };
  for (const method of ["GET", "HEAD", "POST", "PUT"]) {
    const hidden = await describe(`/api/public/${slug}`, method);
    expect(hidden).toEqual(await describe("/api/public/does-not-exist", method));
    expect(hidden.status).toBe(method === "GET" || method === "HEAD" ? 404 : 405);
  }
});

test("極端に深い入れ子の本文を整形して配信しても、サーバーは応答し続ける", async ({
  page,
  slug,
  request,
  baseURL,
}) => {
  await login(page, "editor");
  const body = "[".repeat(200_000) + "]".repeat(200_000);
  await createEntry(page, { slug, body, published: true });
  // 整形すると約 80 GB になる。先頭だけ受け取って切断する。
  const abort = new AbortController();
  const response = await fetch(`${baseURL}/api/public/${slug}`, { signal: abort.signal });
  const reader = response.body?.getReader();
  let received = 0;
  while (received < 5_000_000) received += (await reader?.read())?.value?.length ?? 0;
  expect((await request.get("/healthz")).status()).toBe(200);
  abort.abort();
  await page.getByTestId("output-format").selectOption("minified");
  await save(page, "version 2");
  expect(await (await request.get(`/api/public/${slug}`)).text()).toBe(body);
});

test("DI-1/DI-5 並行する作成・更新・削除は 1 つだけが成功する", async ({
  page,
  slug,
  playwright,
  baseURL,
}) => {
  await login(page, "editor");
  const client = await playwright.request.newContext({ baseURL: baseURL ?? "" });
  await loginDirectly(client, "editor");
  const race = async (path: string, forms: Record<string, string>[]) => {
    const responses = await Promise.all(
      forms.map((form) => client.post(path, { form, ...noRedirect })),
    );
    return responses.map((response) => response.status()).sort();
  };
  const forms = Array.from({ length: 8 }, (_, n) => ({ ...validEntry, name: `n${n}`, slug }));
  expect(await race("/entries/new", forms)).toEqual([302, ...Array(7).fill(400)]);
  await page.goto(`/entries?q=${slug}`);
  await page.getByTestId("entry-row").getByRole("link").click();
  await expect(page.getByTestId("entry-save")).toBeVisible();
  const path = new URL(page.url()).pathname;
  const updates = forms.map((form) => ({ ...form, version: "1" }));
  expect(await race(path, updates)).toEqual([302, ...Array(7).fill(409)]);
  const deletes = forms.map(() => ({ intent: "delete", version: "2" }));
  expect(await race(path, deletes)).toEqual([302, ...Array(7).fill(404)]);
  await client.dispose();
});
