import AxeBuilder from "@axe-core/playwright";
import { createEntry, expect, fillEntry, login, save, test } from "./fixtures.ts";

test("N-6 主要画面にアクセシビリティ違反がない（明暗両方の配色）", async ({ page, slug }) => {
  const check = async (label: string) => {
    const expectNoViolations = async (axe: AxeBuilder, colorScheme: "light" | "dark") => {
      await page.emulateMedia({ colorScheme });
      const { violations } = await axe.analyze();
      const found = violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`);
      expect(found, `${label}（${colorScheme}）`).toEqual([]);
    };
    await expectNoViolations(new AxeBuilder({ page }), "light");
    // 配色で結果が変わるのは、色に関する規則だけ。
    await expectNoViolations(new AxeBuilder({ page }).withTags("cat.color"), "dark");
  };
  await page.goto("/login");
  await page.getByTestId("login-submit").click();
  await expect(page.getByTestId("message-error")).toBeVisible();
  await check("ログイン（エラー）");
  await login(page, "admin");
  await createEntry(page, { slug: `${slug}-draft` });
  await createEntry(page, { slug, published: true });
  await check("エントリの編集（公開中・成功表示）");
  await fillEntry(page, { body: "2" });
  await save(page, "version 2");
  await check("エントリの編集（未公開の変更あり）");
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
