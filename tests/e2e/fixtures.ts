import { type APIRequestContext, test as base, expect, type Page } from "@playwright/test";
import { AppServer } from "./server.ts";

export { expect };

export const PASSWORDS = { admin: "admin1234", editor: "editor1234", viewer: "viewer1234" };
export type Username = keyof typeof PASSWORDS;

/** 4xx の応答に対してブラウザ自身が出す記録。アプリの異常ではない。 */
const EXPECTED_CONSOLE = /Failed to load resource: the server responded with a status of 4\d\d/;

export function watchPage(page: Page, problems: string[]): void {
  page.on("pageerror", (error) => problems.push(`pageerror: ${error.message}`));
  page.on("console", (message) => {
    if (["error", "warning"].includes(message.type()) && !EXPECTED_CONSOLE.test(message.text()))
      problems.push(`console: ${message.text()}`);
  });
}

interface Fixtures {
  /** 確認ダイアログの文言。既定ではすべて承諾する。 */
  dialogs: string[];
  slug: string;
}

export const test = base.extend<Fixtures, { server: AppServer }>({
  // ワーカーごとのサーバー。終了時にデータの不変条件とサーバーのエラー出力を検査する。
  server: [
    // biome-ignore lint/correctness/noEmptyPattern: Playwright は分割代入の形を要求する
    async ({}, use) => {
      const server = new AppServer();
      await server.start();
      await use(server);
      await server.stop();
      server.checkData();
      server.removeData();
      expect(server.errors, "サーバーのエラー出力").toBe("");
    },
    { scope: "worker" },
  ],
  baseURL: ({ server }, use) => use(server.url),
  // ブラウザの例外・コンソールエラーは、どのテストでも失敗にする（ST-2）。
  page: async ({ page }, use) => {
    const problems: string[] = [];
    watchPage(page, problems);
    await use(page);
    expect(problems, "ブラウザのエラー").toEqual([]);
  },
  dialogs: [
    async ({ page }, use) => {
      const messages: string[] = [];
      page.on("dialog", (dialog) => {
        messages.push(dialog.message());
        return dialog.accept();
      });
      await use(messages);
    },
    { auto: true },
  ],
  // biome-ignore lint/correctness/noEmptyPattern: Playwright は分割代入の形を要求する
  slug: async ({}, use, info) => {
    await use(`t-${info.testId.replace(/[^a-z0-9]+/g, "-")}-${info.repeatEachIndex}`);
  },
});

/** 画面からのログイン。ログイン自体の検証（auth.spec.ts）に使う。 */
export async function loginThroughForm(
  page: Page,
  username: string,
  password?: string,
): Promise<void> {
  await page.goto("/login");
  await page.getByTestId("login-username").fill(username);
  await page.getByTestId("login-password").fill(password ?? PASSWORDS[username as Username]);
  await page.getByTestId("login-submit").click();
  await expect(page.getByTestId("logout")).toBeVisible();
}

/** ログイン済みの状態で一覧を開く。速さのため、ログイン画面は通さない。 */
export async function login(page: Page, username: string, password?: string): Promise<void> {
  await loginDirectly(page.request, username, password);
  await page.goto("/entries");
}

export interface EntryInput {
  slug: string;
  name?: string;
  description?: string;
  body?: string;
  format?: "pretty" | "minified";
  envelope?: boolean;
}

export async function fillEntry(page: Page, input: Partial<EntryInput>): Promise<void> {
  if (input.name !== undefined) await page.getByTestId("entry-name").fill(input.name);
  if (input.slug !== undefined) await page.getByTestId("entry-slug").fill(input.slug);
  if (input.description !== undefined)
    await page.getByTestId("entry-description").fill(input.description);
  if (input.body !== undefined) await page.getByTestId("entry-body").fill(input.body);
  if (input.format) await page.getByTestId("output-format").selectOption(input.format);
  if (input.envelope !== undefined)
    await page.getByTestId("output-envelope").setChecked(input.envelope);
}

export async function save(page: Page, expected: string): Promise<void> {
  await page.getByTestId("entry-save").click();
  await expect(page.getByTestId("message-success")).toContainText(expected);
}

/** 保存済みの内容を公開する。 */
export async function publish(page: Page): Promise<void> {
  await page.getByTestId("entry-publish").click();
  await expect(page.getByTestId("message-success")).toContainText("公開しました");
}

export async function createEntry(
  page: Page,
  { published, ...input }: EntryInput & { published?: boolean },
): Promise<void> {
  await page.goto("/entries/new");
  await fillEntry(page, { name: input.slug, body: '{"a":1}', ...input });
  await save(page, "作成しました");
  if (published) await publish(page);
}

export function entryRow(page: Page, slug: string) {
  return page.locator(`[data-testid="entry-row"][data-slug="${slug}"]`);
}

export async function createUser(
  page: Page,
  username: string,
  role: string,
  password = "password1",
): Promise<void> {
  await page.goto("/users");
  await page.getByTestId("user-new").click();
  await page.getByTestId("user-username").fill(username);
  await page.getByTestId("user-password").fill(password);
  await page.getByTestId("user-role").selectOption(role);
  await page.getByTestId("user-save").click();
  await expect(page.getByTestId("message-success")).toContainText(username);
}

/** 画面を通さずにログインし、以後の要求に Cookie を付ける。 */
export async function loginDirectly(
  request: APIRequestContext,
  username: string,
  password = PASSWORDS[username as Username],
): Promise<void> {
  const response = await request.post("/login", { form: { username, password }, maxRedirects: 0 });
  expect(response.status()).toBe(302);
}
