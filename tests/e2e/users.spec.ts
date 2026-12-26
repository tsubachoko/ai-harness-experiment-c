import type { Browser, Page } from "@playwright/test";
import { createUser, expect, login, loginDirectly, test } from "./fixtures.ts";

async function openUser(page: Page, username: string): Promise<void> {
  await page.goto("/users");
  await page.locator(`[data-username="${username}"]`).getByRole("link").click();
  await expect(page.getByTestId("user-username")).toHaveValue(username);
}

async function saveUser(page: Page, message = "保存しました"): Promise<void> {
  await page.getByTestId("user-save").click();
  await expect(page.getByTestId("message-success")).toContainText(message);
}

async function newPage(browser: Browser, baseURL: string | undefined): Promise<Page> {
  return (await browser.newContext({ baseURL: baseURL ?? "" })).newPage();
}

test("F-USER-1/5 作成・ロール変更・パスワード変更・無効化・有効化", async ({
  page,
  browser,
  baseURL,
  dialogs,
}) => {
  await login(page, "admin");
  await createUser(page, "crud_user", "viewer");
  const row = page.locator('[data-testid="user-row"][data-username="crud_user"]');
  for (const text of ["crud_user", "viewer", "有効"]) await expect(row).toContainText(text);
  await expect(row.locator("time")).toHaveText(/^\d{4}-/);
  expect(await page.content()).not.toContain("password1");

  await openUser(page, "crud_user");
  await expect(page.getByTestId("user-username")).not.toBeEditable();
  await expect(page.getByTestId("user-password")).toHaveValue("");
  await page.getByTestId("user-role").selectOption("editor");
  await page.getByTestId("user-password").fill("password2");
  await saveUser(page);
  await expect(row).toContainText("editor");

  const user = await newPage(browser, baseURL);
  await login(user, "crud_user", "password2");
  await expect(user.getByTestId("entry-new")).toBeVisible();

  // F-AUTH-6: 無効化された利用者の次の操作は拒否され、未ログイン扱いになる。
  await openUser(page, "crud_user");
  await page.getByTestId("user-active").uncheck();
  await saveUser(page);
  expect(dialogs.at(-1)).toContain("無効化");
  await expect(row).toContainText("無効");
  await user.getByTestId("nav-history").click();
  await expect(user).toHaveURL(/\/login/);
  await expect(user.getByTestId("message-error")).toContainText("セッションが無効");

  // F-AUTH-3: 無効化された利用者はログインできない。
  await user.getByTestId("login-username").fill("crud_user");
  await user.getByTestId("login-password").fill("password2");
  await user.getByTestId("login-submit").click();
  await expect(user.getByTestId("message-error")).toContainText("無効化されている");

  await openUser(page, "crud_user");
  await page.getByTestId("user-active").check();
  await saveUser(page);
  await login(user, "crud_user", "password2");
  await user.context().close();
});

test("5.1 制約違反は項目と理由を示し、入力を保つ", async ({ page }) => {
  await login(page, "admin");
  await page.goto("/users/new");
  await page.getByTestId("user-username").fill("Bad-Name");
  await page.getByTestId("user-password").fill("short");
  await page.getByTestId("user-role").selectOption("editor");
  await page.getByTestId("user-save").click();
  const error = page.getByTestId("message-error");
  await expect(error).toContainText("ユーザー名: 英小文字");
  await expect(error).toContainText("パスワード: 8〜72 文字");
  await expect(page.getByTestId("user-username")).toHaveValue("Bad-Name");
  await expect(page.getByTestId("user-role")).toHaveValue("editor");
  await page.getByTestId("user-username").fill("viewer");
  await page.getByTestId("user-password").fill("long-enough");
  await page.getByTestId("user-save").click();
  await expect(error).toContainText("重複");
});

test("F-USER-2/3 最後の有効な admin と自分自身は降格・無効化できない", async ({ page, server }) => {
  // 他のテストが作る admin の影響を受けないよう、有効な admin の数は画面から確かめる。
  expect(server.url).toBeTruthy();
  await login(page, "admin");
  await page.goto("/users");
  const others = page
    .locator('[data-testid="user-row"]:not([data-username="admin"])')
    .filter({ hasText: "admin" })
    .filter({ hasText: "有効" });
  const reason = (await others.count()) === 0 ? "最後の有効な admin" : "自分自身";
  await openUser(page, "admin");
  await page.getByTestId("user-role").selectOption("editor");
  await page.getByTestId("user-save").click();
  await expect(page.getByTestId("message-error")).toContainText(reason);
  await page.reload();
  await page.getByTestId("user-active").uncheck();
  await page.getByTestId("user-save").click();
  await expect(page.getByTestId("message-error")).toContainText(reason);
  await page.goto("/users");
  await expect(page.locator('[data-username="admin"]')).toContainText("有効");
});

test("F-USER-4 admin 以外は直接 URL を開いても拒否される", async ({ page }) => {
  for (const username of ["editor", "viewer"]) {
    await login(page, username);
    for (const path of ["/users", "/users/new", "/users/1"]) {
      const response = await page.goto(path);
      expect(response?.status()).toBe(403);
      await expect(page.getByTestId("message-error")).toContainText("権限");
      await expect(page.getByTestId("user-list")).toHaveCount(0);
    }
    await page.getByTestId("logout").click();
    await expect(page.getByTestId("login-submit")).toBeVisible();
  }
});

test("F-USER-2 2 人の admin が HTTP で同時に互いを無効化しても、有効な admin が残る", async ({
  page,
  playwright,
  baseURL,
}) => {
  await login(page, "admin");
  await createUser(page, "race_admin", "admin");
  const link = page.locator('[data-username="race_admin"]').getByRole("link");
  const raceUrl = (await link.getAttribute("href")) ?? "";
  const admin = await playwright.request.newContext({ baseURL: baseURL ?? "" });
  const race = await playwright.request.newContext({ baseURL: baseURL ?? "" });
  await loginDirectly(admin, "admin");
  await loginDirectly(race, "race_admin", "password1");
  const versionOf = async (url: string) =>
    /name="version" value="(\d+)"/.exec(await (await page.request.get(url)).text())?.[1] ?? "";
  const disabled = async (url: string) => ({
    form: { role: "admin", version: await versionOf(url), password: "" },
    maxRedirects: 0,
  });
  const [toRace, toAdmin] = [await disabled(raceUrl), await disabled("/users/1")];
  const responses = await Promise.all([
    admin.post(raceUrl, toRace),
    race.post("/users/1", toAdmin),
  ]);
  const succeeded = responses.filter((r) => r.headers().location === "/users");
  expect(succeeded).toHaveLength(1);

  // どちらが勝っても admin を有効に戻し、後続のテストに影響を残さない。
  const winner = responses[0]?.headers().location === "/users" ? admin : race;
  const loserUrl = winner === admin ? raceUrl : "/users/1";
  const revive = await winner.post(loserUrl, {
    form: { role: "admin", active: "on", version: await versionOfWith(winner, loserUrl) },
    maxRedirects: 0,
  });
  expect(revive.headers().location).toBe("/users");
  await admin.dispose();
  await race.dispose();
});

async function versionOfWith(
  request: import("@playwright/test").APIRequestContext,
  url: string,
): Promise<string> {
  const html = await (await request.get(url)).text();
  return /name="version" value="(\d+)"/.exec(html)?.[1] ?? "";
}
