import AxeBuilder from "@axe-core/playwright";
import { createEntry, expect, login, test } from "./fixtures.ts";

for (const colorScheme of ["light", "dark"] as const)
  test(`N-6 主要画面にアクセシビリティ違反がない（${colorScheme}）`, async ({ page, slug }) => {
    await page.emulateMedia({ colorScheme });
    const check = async (label: string) => {
      const { violations } = await new AxeBuilder({ page }).analyze();
      const found = violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`);
      expect(found, label).toEqual([]);
    };
    await page.goto("/login");
    await page.getByTestId("login-submit").click();
    await expect(page.getByTestId("message-error")).toBeVisible();
    await check("ログイン（エラー）");
    await login(page, "admin");
    await createEntry(page, { slug, published: true });
    await check("エントリの編集（成功表示）");
    const entryPath = new URL(page.url()).pathname;
    await page.goto("/entries/new");
    await page.getByTestId("entry-save").click();
    await expect(page.getByTestId("message-error")).toBeVisible();
    await check("エントリの作成（エラー）");
    await page.goto(`${entryPath}/history`);
    await page.locator("summary").first().click();
    await check("エントリの履歴");
    for (const path of ["/entries", "/history", "/users", "/users/1", "/nope"]) {
      await page.goto(path);
      await check(path);
    }
  });
