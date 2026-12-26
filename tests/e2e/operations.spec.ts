import { execFileSync } from "node:child_process";
import { test as base, expect, type Page, request as requests } from "@playwright/test";
import { VERSION_1_RESPONSES, writeVersion1Data } from "../support/v1-data.ts";
import { loginDirectly } from "./fixtures.ts";
import { AppServer } from "./server.ts";

/** サーバーの起動・強制終了・データ量に関する検証。テストごとに専用のサーバーを使う。 */
const test = base.extend<{ app: AppServer }>({
  // biome-ignore lint/correctness/noEmptyPattern: Playwright は分割代入の形を要求する
  app: async ({}, use) => {
    const app = new AppServer();
    await use(app);
    await app.stop("SIGKILL");
    app.checkData();
    app.removeData();
    expect(app.errors).toBe("");
  },
});

test("N-1 書き込み中に強制終了しても、応答済みの操作は残り、データは壊れない", async ({ app }) => {
  const acknowledged: string[] = [];
  for (let round = 0; round < 4; round++) {
    await app.start();
    const client = await requests.newContext({ baseURL: app.url });
    await loginDirectly(client, "editor");
    let running = true;
    const writer = async (id: number) => {
      for (let n = 0; running; n++) {
        const slug = `r${round}-w${id}-${n}`;
        const post = (url: string, form: Record<string, string>) =>
          client.post(url, { form, maxRedirects: 0 }).catch(() => undefined);
        const body = `"${"x".repeat(20_000)}"`;
        const created = await post("/entries/new", { name: slug, slug, body });
        const url = created?.headers().location;
        if (created?.status() !== 302 || !url) continue;
        const published = await post(url, { intent: "publish", version: "1" });
        if (published?.status() === 302) acknowledged.push(slug);
      }
    };
    const writers = [0, 1, 2, 3].map(writer);
    await new Promise((resolve) => setTimeout(resolve, 300 + round * 70));
    await app.stop("SIGKILL");
    running = false;
    await Promise.all(writers);
    await client.dispose();
    expect(app.checkData()).toContain("問題 0 件");
  }
  expect(acknowledged.length).toBeGreaterThan(20);
  await app.start();
  for (const slug of acknowledged)
    expect((await fetch(`${app.url}/api/public/${slug}`)).status, slug).toBe(200);
});

test("N-1/N-2 初期化の途中で強制終了しても次は正常に起動し、10 秒以内に応答する", async ({
  app,
}) => {
  for (const delay of [60, 100, 140, 180, 220, 260]) {
    const starting = app.start().catch(() => undefined);
    await new Promise((resolve) => setTimeout(resolve, delay));
    await app.stop("SIGKILL");
    await Promise.race([starting, new Promise((resolve) => setTimeout(resolve, 50))]);
  }
  expect(await app.start()).toBeLessThan(10_000);
  const client = await requests.newContext({ baseURL: app.url });
  for (const username of ["admin", "editor", "viewer"]) await loginDirectly(client, username);
  await client.dispose();
});

test("N-5 保存時にサーバーへ接続できなくても、理由を示し、復旧後に同じ画面から保存できる", async ({
  app,
  page,
}) => {
  await app.start();
  await loginAt(page, app.url);
  await page.goto(`${app.url}/entries/new`);
  await page.getByTestId("entry-name").fill("途切れても残る");
  await page.getByTestId("entry-slug").fill("offline");
  await page.getByTestId("entry-body").fill("[1]");
  await expect(page.getByTestId("entry-save")).toBeEnabled();
  for (const expected of ["作成しました", "version 2"]) {
    await app.stop("SIGKILL");
    await page.getByTestId("entry-save").click();
    await expect(page.getByTestId("message-error")).toContainText("接続できない");
    await expect(page.getByTestId("entry-name")).toHaveValue("途切れても残る");
    await app.start();
    await page.getByTestId("entry-save").click();
    await expect(page.getByTestId("message-success")).toContainText(expected);
  }
});

test("N-7 旧版のデータで起動すると、配信内容を保ったまま移行し、以後も使える", async ({
  app,
  page,
}) => {
  writeVersion1Data(app.dataDirectory);
  // 移行の途中で強制終了しても、次の起動でやり直せる。
  for (const delay of [80, 120, 160, 200]) {
    const starting = app.start().catch(() => undefined);
    await new Promise((resolve) => setTimeout(resolve, delay));
    await app.stop("SIGKILL");
    await Promise.race([starting, new Promise((resolve) => setTimeout(resolve, 50))]);
  }
  const checkResponses = async () => {
    for (const [slug, expected] of Object.entries(VERSION_1_RESPONSES)) {
      const response = await fetch(`${app.url}/api/public/${slug}`);
      expect({ status: response.status, body: await response.text() }, slug).toEqual(expected);
    }
  };
  await app.start();
  await checkResponses();
  const migrated = app.checkData();
  expect(migrated).toContain("エントリ 7 件");
  await app.stop();
  await app.start();
  await checkResponses();
  expect(app.checkData()).toBe(migrated);

  await loginAt(page, app.url, "admin");
  await expect(page.locator('[data-testid="entry-row"][data-owner="admin"]')).toHaveCount(7);
  await page.goto(`${app.url}/history?target=pub-pretty`);
  const row = page.getByTestId("history-row").first();
  await expect(row).toContainText("移行");
  await row.locator("summary").click();
  await expect(row.getByRole("row", { name: "公開設定" })).toContainText("true（なし）");
  await page.goto(`${app.url}/entries?q=pub-pretty`);
  await page.getByTestId("entry-row").getByRole("link").click();
  await page.getByTestId("entry-body").fill("2");
  await page.getByTestId("entry-save").click();
  await expect(page.getByTestId("message-success")).toContainText("version 1 のまま");
  await checkResponses();
  await page.getByTestId("entry-publish").click();
  await expect(page.getByTestId("message-success")).toContainText("version 2 を公開しました");
  expect(await (await fetch(`${app.url}/api/public/pub-pretty`)).text()).toBe("2");
});

async function measure(label: string, action: () => Promise<unknown>): Promise<void> {
  const began = performance.now();
  await action();
  const elapsed = Math.round(performance.now() - began);
  test.info().annotations.push({ type: "計測", description: `${label}: ${elapsed} ms` });
  console.log(`      ${label}: ${elapsed} ms`);
  expect(elapsed, label).toBeLessThan(2000);
}

test("N-3 エントリ 500 件・履歴 5000 件で、一覧・検索・履歴が 2 秒以内", async ({ app, page }) => {
  const env = { ...process.env, DATA_DIR: app.dataDirectory };
  execFileSync("npm", ["run", "-s", "seed:data"], { env });
  await app.start();
  await loginAt(page, app.url);
  const rows = page.getByTestId("entry-row");
  await measure("一覧の表示", async () => {
    await page.goto(`${app.url}/entries`);
    await expect(rows).toHaveCount(500);
  });
  await measure("検索（1 件に絞る）", async () => {
    await page.getByTestId("entry-search").fill("ENTRY-499");
    await expect(rows).toHaveCount(1);
  });
  await measure("検索の解除（500 件へ戻る）", async () => {
    await page.getByTestId("entry-search").fill("");
    await expect(rows).toHaveCount(500);
  });
  await measure("エントリを開く", async () => {
    await rows.first().getByRole("link").click();
    await expect(page.getByTestId("entry-save")).toBeVisible();
  });
  await measure("保存", async () => {
    await page.getByTestId("entry-save").click();
    await expect(page.getByTestId("message-success")).toBeVisible();
  });
  await measure("履歴一覧の表示", async () => {
    await page.getByTestId("nav-history").click();
    await expect(page.getByTestId("history-row")).toHaveCount(50);
  });
  await measure("履歴の絞り込み", async () => {
    await page.getByTestId("history-target-filter").fill("entry-3");
    await expect(page.getByTestId("history-row")).toHaveCount(10);
  });
  await measure("最後のページの履歴", async () => {
    await page.goto(`${app.url}/history?page=100`);
    await expect(page.getByTestId("history-row").first()).toBeVisible();
  });
});

async function loginAt(page: Page, url: string, username = "editor"): Promise<void> {
  await page.goto(`${url}/login`);
  await page.getByTestId("login-username").fill(username);
  await page.getByTestId("login-password").fill(`${username}1234`);
  await page.getByTestId("login-submit").click();
  await expect(page.getByTestId("logout")).toBeVisible();
}
