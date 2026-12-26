import type { APIRequestContext } from "@playwright/test";
import {
  createEntry,
  entryRow,
  expect,
  fillEntry,
  login,
  loginDirectly,
  publish,
  save,
  test,
} from "./fixtures.ts";

/** 公開版の分離（変更書 3 章）と条件付き取得（変更書 5 章）。 */

test.beforeEach(async ({ page }) => login(page, "editor"));

test("F-PUB-1/2/3/7 F-ENTRY-6 保存では本文が配信されず、公開で反映され、非公開で止まる", async ({
  page,
  slug,
  request,
}) => {
  const state = page.getByTestId("entry-public-state");
  const success = page.getByTestId("message-success");
  const delivered = async () => (await request.get(`/api/public/${slug}`)).text();
  await createEntry(page, { slug, body: "1", format: "minified" });
  await expect(page.getByTestId("entry-unpublish")).toHaveCount(0);

  await page.getByTestId("entry-publish").click();
  await expect(success).toContainText("version 1 を公開しました");
  await expect(state).toHaveAttribute("data-state", "published");
  expect(await delivered()).toBe("1");

  await fillEntry(page, { body: "2" });
  await save(page, "配信中の本文は version 1 のまま");
  await expect(state).toHaveAttribute("data-state", "stale");
  await expect(state).toContainText("未公開の変更あり");
  expect(await delivered()).toBe("1");

  // 出力設定は保存した時点で反映され、エンベロープの version は公開版のものになる。
  await fillEntry(page, { envelope: true });
  await save(page, "version 3");
  expect(JSON.parse(await delivered())).toMatchObject({ slug, version: 1, data: 1 });
  await publish(page);
  expect(JSON.parse(await delivered())).toMatchObject({ slug, version: 3, data: 2 });

  await page.getByTestId("entry-unpublish").click();
  await expect(success).toContainText("非公開にしました");
  await expect(state).toHaveAttribute("data-state", "unpublished");
  expect((await request.get(`/api/public/${slug}`)).status()).toBe(404);

  await page.getByTestId("entry-history").click();
  const rows = page.getByTestId("history-row");
  await expect(rows.nth(0)).toContainText("非公開");
  await expect(rows.nth(1).locator(".badge")).toHaveText("公開");
  await expect(rows.nth(1)).toContainText("version 3");
});

test("F-PUB-4 表示後に他者が更新した内容は公開できず、競合と分かる", async ({
  page,
  slug,
  context,
  request,
}) => {
  await createEntry(page, { slug, body: "1", published: true });
  const other = await context.newPage();
  await other.goto(page.url());
  await fillEntry(other, { body: "2" });
  await save(other, "version 2");
  for (let attempt = 0; attempt < 2; attempt++) {
    await page.getByTestId("entry-publish").click();
    await expect(page.getByTestId("message-error")).toContainText("競合");
    await expect(page.getByTestId("message-error")).toContainText("公開していません");
  }
  expect(await (await request.get(`/api/public/${slug}`)).text()).toBe("1");
  await page.reload();
  await publish(page);
  expect(await (await request.get(`/api/public/${slug}`)).text()).toBe("2");
});

test("公開しても、保存していない入力は公開されず、画面に残る", async ({ page, slug, request }) => {
  await createEntry(page, { slug, body: "1" });
  await fillEntry(page, { body: "[2]" });
  await publish(page);
  await expect(page.getByTestId("entry-body")).toHaveValue("[2]");
  expect(await (await request.get(`/api/public/${slug}`)).text()).toBe("1");
  await save(page, "version 2");
});

test("F-LIST-1/3 一覧の行が 3 つの公開状態を示し、状態ごとに絞り込める", async ({ page, slug }) => {
  await createEntry(page, { slug: `${slug}-a` });
  await createEntry(page, { slug: `${slug}-b`, published: true });
  await createEntry(page, { slug: `${slug}-c`, published: true });
  await fillEntry(page, { body: "2" });
  await save(page, "version 2");
  await page.goto(`/entries?q=${slug}`);
  const rows = page.getByTestId("entry-row");
  await expect(rows).toHaveCount(3);
  for (const [suffix, state, label] of [
    ["a", "unpublished", "非公開"],
    ["b", "published", "公開中"],
    ["c", "stale", "公開中・未公開の変更あり"],
  ] as const) {
    const row = entryRow(page, `${slug}-${suffix}`);
    await expect(row).toHaveAttribute("data-state", state);
    await expect(row.getByTestId("entry-public-state")).toHaveText(label);
    await page.getByTestId("entry-state-filter").selectOption(state);
    await expect(rows).toHaveCount(1);
    await expect(rows).toHaveAttribute("data-slug", `${slug}-${suffix}`);
    await page.getByTestId("entry-state-filter").selectOption("");
    await expect(rows).toHaveCount(3);
  }
});

test("F-API-1/2/3/4 ETag が一致すれば 304、公開版や出力設定が変われば 200、非公開なら 404", async ({
  page,
  slug,
  request,
}) => {
  const path = `/api/public/${slug}`;
  const get = (tag?: string, method = "GET") =>
    request.fetch(path, { method, headers: tag ? { "If-None-Match": tag } : {} });
  const currentTag = async () => {
    const response = await get();
    expect(response.status()).toBe(200);
    expect(response.headers()["cache-control"]).toBe("no-cache");
    return response.headers().etag ?? "";
  };
  await createEntry(page, { slug, body: "1" });
  expect((await get("*")).status()).toBe(404);
  await publish(page);
  const first = await currentTag();
  expect(first).toMatch(/^".+"$/);

  for (const tag of [first, `W/${first}`, `"other", ${first}`, "*"]) {
    const response = await get(tag);
    expect(response.status(), tag).toBe(304);
    expect(response.headers().etag).toBe(first);
    expect((await response.body()).length).toBe(0);
  }
  expect((await get(first, "HEAD")).status()).toBe(304);
  const mismatch = await get('"other"');
  expect(mismatch.status()).toBe(200);
  expect(await mismatch.text()).toBe("1");

  // 本文の保存だけでは配信内容が変わらないので、304 のまま。
  await fillEntry(page, { body: "2" });
  await save(page, "version 2");
  expect((await get(first)).status()).toBe(304);

  const seen = new Set([first]);
  const expectChanged = async () => {
    for (const tag of seen) expect((await get(tag)).status()).toBe(200);
    const tag = await currentTag();
    expect(seen.has(tag)).toBe(false);
    seen.add(tag);
  };
  await publish(page);
  await expectChanged();
  await fillEntry(page, { format: "minified" });
  await save(page, "version 3");
  await expectChanged();
  await fillEntry(page, { envelope: true });
  await save(page, "version 4");
  await expectChanged();
  // 本文が同じでも、公開版を更新したら古い ETag は使えない（F-API-4）。
  await publish(page);
  await expectChanged();

  await page.getByTestId("entry-unpublish").click();
  await expect(page.getByTestId("message-success")).toContainText("非公開にしました");
  const missing = await request.get("/api/public/does-not-exist");
  for (const tag of [undefined, ...seen, "*"]) {
    const response = await get(tag);
    expect(response.status()).toBe(404);
    expect(response.headers().etag).toBeUndefined();
    expect(await response.text()).toBe(await missing.text());
  }
});

test("更新と公開が同時に来ても、見ていない内容は公開されない（F-PUB-4, DI-5）", async ({
  page,
  slug,
  playwright,
  baseURL,
}) => {
  await createEntry(page, { slug, body: "1" });
  const path = new URL(page.url()).pathname;
  const client: APIRequestContext = await playwright.request.newContext({ baseURL: baseURL ?? "" });
  await loginDirectly(client, "editor");
  const post = (form: Record<string, string>) => client.post(path, { form, maxRedirects: 0 });
  for (let version = 1; version <= 10; version++) {
    const content = { name: slug, slug, body: String(version + 1), outputFormat: "pretty" };
    const [updated, published] = await Promise.all([
      post({ ...content, version: String(version) }),
      post({ intent: "publish", version: String(version) }),
    ]);
    expect(updated?.status()).toBe(302);
    // 公開が先なら読み込んだ版が、更新が先なら競合になり以前の版が配信され続ける。
    const response = await client.get(`/api/public/${slug}`);
    if (published?.status() === 302) expect(await response.text()).toBe(String(version));
    else {
      expect(published?.status()).toBe(409);
      if (response.status() === 200) expect(Number(await response.text())).toBeLessThan(version);
    }
  }
  await client.dispose();
});
