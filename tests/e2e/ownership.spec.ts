import type { Browser, Page } from "@playwright/test";
import {
  createEntry,
  createUser,
  entryRow,
  expect,
  fillEntry,
  login,
  loginDirectly,
  save,
  test,
} from "./fixtures.ts";

/** 担当者（変更書 4 章）。 */

const PASSWORD = "password1";
const usernameFor = (slug: string) => slug.replace(/-/g, "_").slice(-32);

async function open(browser: Browser, baseURL: string | undefined, username: string) {
  const page = await (await browser.newContext({ baseURL: baseURL ?? "" })).newPage();
  page.on("dialog", (dialog) => dialog.accept());
  await login(page, username, username === "admin" || username === "editor" ? undefined : PASSWORD);
  return page;
}

async function assignTo(admin: Page, username: string): Promise<void> {
  await admin.getByTestId("entry-owner").selectOption(username);
  await admin.getByTestId("entry-save").click();
  await expect(admin.getByTestId("message-success")).toBeVisible();
  await expect(admin.getByTestId("entry-owner")).toHaveValue(username);
}

test("F-OWN-2 他人が担当のエントリは閲覧だけでき、直接リクエストも拒否される", async ({
  page,
  slug,
  browser,
  baseURL,
  playwright,
}) => {
  await login(page, "admin");
  const other = usernameFor(slug);
  await createUser(page, other, "editor", PASSWORD);
  await createEntry(page, { slug, body: '"見える"', published: true });
  const url = new URL(page.url()).pathname;
  const creation = page.locator('input[name="historyId"]').last();
  await page.goto(`${url}/history`);
  const historyId = await creation.inputValue();
  const latest = await page.locator('input[name="latest"]').last().inputValue();

  const reader = await open(browser, baseURL, other);
  await reader.goto(url);
  await expect(reader.getByTestId("entry-body")).toHaveValue('"見える"');
  await expect(reader.getByTestId("entry-body")).not.toBeEditable();
  await expect(reader.locator("main")).toContainText("担当者は「admin」");
  for (const id of ["save", "delete", "publish", "unpublish", "owner"])
    await expect(reader.getByTestId(`entry-${id}`)).toHaveCount(0);
  await reader.getByTestId("entry-history").click();
  await expect(reader.getByTestId("history-row")).toHaveCount(2);
  await expect(reader.getByTestId("history-restore")).toHaveCount(0);

  const client = await playwright.request.newContext({ baseURL: baseURL ?? "" });
  await loginDirectly(client, other, PASSWORD);
  const content = { name: "x", slug, body: "{}", outputFormat: "pretty", version: "1" };
  const writes: [string, Record<string, string>][] = [
    [url, content],
    [url, { ...content, owner: other }],
    [url, { ...content, owner: other, loadedOwner: other }],
    [url, { intent: "delete", version: "1" }],
    [url, { intent: "publish", version: "1" }],
    [url, { intent: "unpublish", version: "1" }],
    [`${url}/history`, { historyId, latest }],
    ["/history", { historyId, latest }],
    [`/history/${historyId}`, { historyId, latest }],
  ];
  for (const suffix of ["", ".data"])
    for (const [path, form] of writes) {
      const response = await client.post(path + suffix, { form, maxRedirects: 0 });
      expect(response.status(), JSON.stringify([path, form])).toBe(403);
      expect(await response.text()).toContain("担当者は「admin」");
    }
  await page.reload();
  await expect(page.getByTestId("history-row")).toHaveCount(2);
  await client.dispose();
  await reader.context().close();
});

test("F-OWN-1/3/4 作成者が担当者になり、admin だけが version を増やさずに付け替えられる", async ({
  page,
  slug,
  browser,
  baseURL,
}) => {
  await login(page, "admin");
  const other = usernameFor(slug);
  await createUser(page, other, "editor", PASSWORD);
  const editor = await open(browser, baseURL, "editor");
  await createEntry(editor, { slug });
  await expect(editor.getByTestId("entry-owner")).toHaveCount(0);
  await editor.goto("/entries");
  await expect(entryRow(editor, slug)).toHaveAttribute("data-owner", "editor");
  await entryRow(editor, slug).getByRole("link").click();
  await expect(editor.getByTestId("entry-save")).toBeVisible();

  await page.goto(editor.url());
  const owner = page.getByTestId("entry-owner");
  await expect(owner).toHaveValue("editor");
  const options = await owner.locator("option").allTextContents();
  expect(options).toEqual(expect.arrayContaining(["admin", "editor", other]));
  expect(options).not.toContain("viewer");
  await assignTo(page, other);
  await expect(page.locator(".meta").first()).toContainText("version1");
  await page.getByTestId("entry-history").click();
  const latest = page.getByTestId("history-row").first();
  await expect(latest).toContainText("担当者変更");
  await latest.locator("summary").click();
  await expect(latest.getByRole("row", { name: "担当者" })).toContainText(`editor${other}`);

  // 開いたままだった元の担当者の保存は、入力を残して理由を示す。
  await fillEntry(editor, { name: "間に合わない" });
  await editor.getByTestId("entry-save").click();
  await expect(editor.getByTestId("message-error")).toContainText(`担当者は「${other}」`);
  await expect(editor.getByTestId("entry-name")).toHaveValue("間に合わない");
  await editor.reload();
  await expect(editor.getByTestId("entry-save")).toHaveCount(0);

  const assigned = await open(browser, baseURL, other);
  await assigned.goto(editor.url());
  await fillEntry(assigned, { name: "引き継いだ" });
  await save(assigned, "version 2");
  for (const each of [editor, assigned]) await each.context().close();
});

test("2 人の admin の付け替えが重なっても、後から黙って上書きしない", async ({
  page,
  slug,
  context,
}) => {
  await login(page, "admin");
  await createEntry(page, { slug });
  const other = await context.newPage();
  await other.goto(page.url());
  await assignTo(other, "editor");
  // 担当者に触れない公開では、選択欄が最新の担当者に変わるだけで、付け替えは保たれる。
  await fillEntry(page, { name: "入力中" });
  await page.getByTestId("entry-publish").click();
  await expect(page.getByTestId("message-success")).toBeVisible();
  await expect(page.getByTestId("entry-owner")).toHaveValue("editor");
  await expect(page.getByTestId("entry-name")).toHaveValue("入力中");
  await assignTo(other, "admin");
  await page.getByTestId("entry-owner").selectOption("admin");
  await save(page, "version 2");
  await expect(page.getByTestId("entry-owner")).toHaveValue("admin");
});

test("F-OWN-5 無効化した担当者のエントリは担当者が変わらず、admin が付け替えられる", async ({
  page,
  slug,
  browser,
  baseURL,
}) => {
  await login(page, "admin");
  const former = usernameFor(slug);
  await createUser(page, former, "editor", PASSWORD);
  const owner = await open(browser, baseURL, former);
  await createEntry(owner, { slug });
  const url = owner.url();
  await page.goto("/users");
  await page.locator(`[data-username="${former}"]`).getByRole("link").click();
  await page.getByTestId("user-active").uncheck();
  await page.getByTestId("user-save").click();
  await expect(page.getByTestId("message-success")).toBeVisible();

  await page.goto(url);
  await expect(page.getByTestId("entry-owner")).toHaveValue(former);
  await expect(page.getByTestId("entry-owner").locator(":checked")).toContainText("変更権限なし");
  await fillEntry(page, { name: "代理で変更" });
  await save(page, "version 2");
  await expect(page.getByTestId("entry-owner")).toHaveValue(former);
  await assignTo(page, "editor");
  await expect(page.getByTestId("entry-owner")).not.toContainText(former);
  await owner.context().close();
});

test("F-OWN-6 自分の担当のみに絞り込み、検索・公開状態と併用でき、戻る操作にも追随する", async ({
  page,
  slug,
  browser,
  baseURL,
}) => {
  await login(page, "admin");
  await createEntry(page, { slug: `${slug}-a`, published: true });
  await createEntry(page, { slug: `${slug}-b` });
  const editor = await open(browser, baseURL, "editor");
  await createEntry(editor, { slug: `${slug}-c`, published: true });
  await editor.context().close();

  await page.getByTestId("nav-entries").click();
  const rows = page.getByTestId("entry-row");
  const mine = page.getByTestId("entry-mine");
  await page.getByTestId("entry-search").fill(slug);
  await expect(rows).toHaveCount(3);
  await mine.check();
  await expect(rows).toHaveCount(2);
  await page.getByTestId("entry-state-filter").selectOption("published");
  await expect(rows).toHaveCount(1);
  await expect(rows).toHaveAttribute("data-slug", `${slug}-a`);
  await page.reload();
  await expect(mine).toBeChecked();
  await expect(rows).toHaveCount(1);

  await page.getByTestId("nav-entries").click();
  await expect(mine).not.toBeChecked();
  await page.goBack();
  await expect(mine).toBeChecked();
  await mine.uncheck();
  await expect(rows).toHaveCount(2);
});

test("F-OWN-7 削除済みの復元は、削除時点の担当者か admin にだけ示され、復元した人が担当者になる", async ({
  page,
  slug,
  browser,
  baseURL,
}) => {
  await login(page, "admin");
  await createEntry(page, { slug });
  await assignTo(page, "editor");
  const url = new URL(page.url()).pathname;
  const other = usernameFor(slug);
  await createUser(page, other, "editor", PASSWORD);
  await page.goto(url);
  await page.getByTestId("entry-delete").click();
  await expect(page.getByTestId("message-success")).toContainText("削除しました");

  const [stranger, editor] = [
    await open(browser, baseURL, other),
    await open(browser, baseURL, "editor"),
  ];
  await stranger.goto(`${url}/history`);
  await expect(stranger.getByTestId("history-row").first()).toContainText("削除");
  await expect(stranger.getByTestId("history-restore")).toHaveCount(0);
  await editor.goto(`${url}/history`);
  await expect(editor.getByTestId("history-restore")).toHaveCount(3);
  await page.goto(`${url}/history`);
  await page.getByTestId("history-restore").first().click();
  await expect(page.getByTestId("message-success")).toContainText("非公開");
  await expect(page.getByTestId("entry-owner")).toHaveValue("admin");
  for (const each of [stranger, editor]) await each.context().close();
});
