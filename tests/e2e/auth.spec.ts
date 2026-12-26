import { expect, loginThroughForm, test } from "./fixtures.ts";

test("F-AUTH-1 未ログインなら保護画面からログイン画面へ誘導し、ログイン後に元の画面へ戻る", async ({
  page,
}) => {
  for (const path of ["/", "/entries", "/entries/new", "/entries/1", "/history", "/users"]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/login\?redirectTo=/);
  }
  await page.goto("/history?type=user");
  await page.getByTestId("login-username").fill("viewer");
  await page.getByTestId("login-password").fill("viewer1234");
  await page.getByTestId("login-submit").click();
  await expect(page).toHaveURL(/\/history\?type=user$/);
});

test("F-AUTH-2 誤ったパスワードは理由を示し、入力したユーザー名を残す", async ({ page }) => {
  await page.goto("/login");
  await page.getByTestId("login-username").fill("admin");
  await page.getByTestId("login-password").fill("wrong");
  await page.getByTestId("login-submit").click();
  await expect(page.getByTestId("message-error")).toContainText("正しくありません");
  await expect(page.getByTestId("login-username")).toHaveValue("admin");
  await page.goto("/entries");
  await expect(page).toHaveURL(/\/login/);
});

test("F-AUTH-2 3 つの固定ユーザーでログインでき、ナビゲーションはロールに応じる", async ({
  browser,
}) => {
  for (const [username, seesUsers] of [
    ["admin", true],
    ["editor", false],
    ["viewer", false],
  ] as const) {
    const page = await (await browser.newContext()).newPage();
    await loginThroughForm(page, username);
    await expect(page.getByTestId("nav-entries")).toBeVisible();
    await expect(page.getByTestId("nav-history")).toBeVisible();
    await expect(page.getByTestId("nav-users")).toBeVisible({ visible: seesUsers });
    await page.context().close();
  }
});

test("F-AUTH-4 ログアウト後は、控えておいた Cookie でも未ログイン扱いになる", async ({ page }) => {
  await loginThroughForm(page, "viewer");
  const cookies = await page.context().cookies();
  await page.getByTestId("logout").click();
  await expect(page.getByTestId("message-success")).toContainText("ログアウト");
  await page.context().addCookies(cookies);
  await page.goto("/entries");
  await expect(page).toHaveURL(/\/login/);
  await expect(page.getByTestId("message-error")).toContainText("セッションが無効");
});

test("ログイン後の遷移先に外部サイトを指定できない", async ({ request }) => {
  for (const target of ["//evil.example", "https://evil.example", "/\\evil.example", "\t//evil"]) {
    const response = await request.post(`/login?${new URLSearchParams({ redirectTo: target })}`, {
      form: { username: "viewer", password: "viewer1234" },
      maxRedirects: 0,
    });
    expect(response.headers().location, target).toBe("/entries");
  }
});
