import {
  createEntry,
  entryRow,
  expect,
  fillEntry,
  login,
  publish,
  save,
  test,
} from "./fixtures.ts";

test.beforeEach(async ({ page }) => login(page, "editor"));

test("F-ENTRY-1 作成し、一覧・公開エンドポイントに反映される", async ({ page, slug, request }) => {
  await createEntry(page, { slug, name: "設定", body: '{ "b": [1, {}], "a": "あ" }' });
  await expect(page.getByTestId("entry-public-state")).toHaveAttribute("data-state", "unpublished");
  await expect(page.getByTestId("output-format")).toHaveValue("pretty");
  await expect(page.getByTestId("output-envelope")).not.toBeChecked();
  expect((await request.get(`/api/public/${slug}`)).status()).toBe(404);

  await page.getByTestId("nav-entries").click();
  const row = entryRow(page, slug);
  await expect(row).toContainText("設定");
  await expect(row).toContainText("非公開");
  await expect(row).toContainText("editor");
  await expect(row.locator("time")).toHaveText(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/);
});

test("F-ENTRY-1 制約違反は項目と理由を示し、入力を保ったまま保存しない", async ({ page, slug }) => {
  await page.goto("/entries/new");
  await fillEntry(page, { name: "", slug: "Bad_Slug", body: '{\n  "a": 1,\n}', envelope: true });
  await page.getByTestId("entry-save").click();
  const error = page.getByTestId("message-error");
  await expect(error).toBeFocused();
  await expect(error).toContainText("名前: 必須です");
  await expect(error).toContainText("slug: 形式が正しくありません");
  await expect(error).toContainText("本文（JSON）: JSON の構文が正しくありません（3 行 1 列付近）");
  await expect(page.getByTestId("entry-slug")).toHaveValue("Bad_Slug");
  await expect(page.getByTestId("entry-slug")).toHaveAccessibleDescription(
    /形式が正しくありません/,
  );
  await expect(page.getByTestId("output-envelope")).toBeChecked();

  // 直せばそのまま保存できる（ST-5）。
  await fillEntry(page, { name: "直した", slug, body: "[]" });
  await save(page, "作成しました");
  await expect(page.getByTestId("message-error")).toHaveCount(0);

  await page.goto("/entries/new");
  await fillEntry(page, { name: "重複", slug, body: "[]" });
  await page.getByTestId("entry-save").click();
  await expect(error).toContainText("重複");
});

test("F-ENTRY-1 1 MB を超える本文を拒否し、1 MB ちょうどは保存・配信できる", async ({
  page,
  slug,
  request,
}) => {
  const limit = 1024 * 1024;
  await page.goto("/entries/new");
  await fillEntry(page, { name: "大", slug, body: `"${"a".repeat(limit - 1)}"` });
  await page.getByTestId("entry-save").click();
  await expect(page.getByTestId("message-error")).toContainText("本文（JSON）: 1 MB 以下");
  const body = `"${'\\"'.repeat(limit / 2 - 1)}"`;
  await fillEntry(page, { body });
  await save(page, "作成しました");
  await publish(page);
  expect(await (await request.get(`/api/public/${slug}`)).text()).toBe(body);
});

test("受信上限（16 MB）を超える本文でも、切断せずに理由を示す", async ({ page, slug }) => {
  await page.goto("/entries/new");
  await fillEntry(page, { name: "巨大", slug });
  await page.getByTestId("entry-body").evaluate((element: HTMLTextAreaElement) => {
    element.value = "a".repeat(17 * 1024 * 1024);
  });
  await page.getByTestId("entry-save").click();
  await expect(page.getByTestId("message-error")).toContainText("1 MB 以下");
});

test("F-ENTRY-2/6 全属性を編集でき、出力設定は即座に配信へ反映される", async ({
  page,
  slug,
  request,
}) => {
  const value = { n: [1, { x: null }] };
  await createEntry(page, { slug, body: JSON.stringify(value), published: true });
  const publicBody = async (key = slug) => {
    const response = await request.get(`/api/public/${key}`);
    expect(response.status()).toBe(200);
    expect(response.headers()["content-type"]).toBe("application/json");
    return response.text();
  };
  expect(await publicBody()).toBe(JSON.stringify(value, null, 2));

  await fillEntry(page, { format: "minified" });
  await save(page, "version 2");
  expect(await publicBody()).toBe(JSON.stringify(value));

  await fillEntry(page, { envelope: true });
  await save(page, "version 3");
  await publish(page);
  const envelope = JSON.parse(await publicBody());
  expect(Object.keys(envelope)).toEqual(["slug", "version", "updatedAt", "data"]);
  expect(envelope).toMatchObject({ slug, version: 3, data: value });

  const renamed = `${slug}-x`;
  await fillEntry(page, { slug: renamed, name: "改名", description: "説明\n2 行目" });
  await save(page, "version 4");
  await page.reload();
  await expect(page.getByTestId("entry-name")).toHaveValue("改名");
  await expect(page.getByTestId("entry-description")).toHaveValue("説明\n2 行目");
  expect((await request.get(`/api/public/${slug}`)).status()).toBe(404);
  expect(JSON.parse(await publicBody(renamed)).slug).toBe(renamed);

  await page.getByTestId("entry-unpublish").click();
  await expect(page.getByTestId("message-success")).toContainText("非公開にしました");
  expect((await request.get(`/api/public/${renamed}`)).status()).toBe(404);
});

test("F-ENTRY-3 2 つのタブの同時編集は先勝ちで、後発は入力を失わず競合を知らされる", async ({
  page,
  slug,
  context,
}) => {
  await createEntry(page, { slug });
  const other = await context.newPage();
  await other.goto(page.url());
  await fillEntry(other, { name: "先" });
  await save(other, "version 2");

  await fillEntry(page, { name: "後" });
  for (let attempt = 0; attempt < 2; attempt++) {
    // 同じ画面から押し直しても、上書きできてはならない。
    await page.getByTestId("entry-save").click();
    await expect(page.getByTestId("message-error")).toContainText("競合");
    await expect(page.getByTestId("message-success")).toHaveCount(0);
    await expect(page.getByTestId("entry-name")).toHaveValue("後");
  }
  await page.reload();
  await expect(page.getByTestId("entry-name")).toHaveValue("先");
});

test("F-ENTRY-4/5 削除は確認を挟み、取り消せる。削除後は slug を再利用できる", async ({
  page,
  slug,
  request,
  dialogs,
}) => {
  await createEntry(page, { slug, published: true });
  const url = page.url();
  await page.evaluate(() => {
    window.confirm = () => false;
  });
  await page.getByTestId("entry-delete").click();
  await expect(page).toHaveURL(url);
  expect((await request.get(`/api/public/${slug}`)).status()).toBe(200);

  await page.reload();
  await page.getByTestId("entry-delete").click();
  await expect(page.getByTestId("message-success")).toContainText("削除しました");
  expect(dialogs.at(-1)).toContain("削除");
  await expect(page.locator(`[data-slug="${slug}"]`)).toHaveCount(0);
  expect((await request.get(`/api/public/${slug}`)).status()).toBe(404);

  await page.goto(url);
  await expect(page.getByTestId("message-error")).toContainText("見つかりません");
  await expect(page.getByTestId("nav-entries")).toBeVisible();
  await createEntry(page, { slug });
});

test("編集中に他者が削除しても、入力を残して理由を示す", async ({ page, slug, context }) => {
  await createEntry(page, { slug });
  const other = await context.newPage();
  other.on("dialog", (dialog) => dialog.accept());
  await other.goto(page.url());
  await other.getByTestId("entry-delete").click();
  await expect(other.getByTestId("message-success")).toBeVisible();
  await fillEntry(page, { name: "編集中" });
  await page.getByTestId("entry-save").click();
  await expect(page.getByTestId("message-error")).toContainText("削除された可能性");
  await expect(page.getByTestId("entry-name")).toHaveValue("編集中");
});

test("F-ENTRY-7 viewer は内容を閲覧できるが、変更する操作が画面にない", async ({
  page,
  slug,
  browser,
  baseURL,
}) => {
  await createEntry(page, { slug, body: '"見える"', published: true });
  const viewer = await (await browser.newContext({ baseURL: baseURL ?? "" })).newPage();
  await login(viewer, "viewer");
  await expect(viewer.getByTestId("entry-new")).toHaveCount(0);
  await viewer.goto(page.url());
  await expect(viewer.getByTestId("entry-body")).toHaveValue('"見える"');
  await expect(viewer.getByTestId("entry-body")).not.toBeEditable();
  for (const id of ["output-format", "output-envelope"])
    await expect(viewer.getByTestId(id)).toBeDisabled();
  for (const id of ["save", "delete", "publish", "unpublish", "owner"])
    await expect(viewer.getByTestId(`entry-${id}`)).toHaveCount(0);
  await viewer.getByTestId("entry-history").click();
  await expect(viewer.getByTestId("history-row")).toHaveCount(2);
  await expect(viewer.getByTestId("history-restore")).toHaveCount(0);
  await viewer.goto("/entries/new");
  await expect(viewer.getByTestId("message-error")).toContainText("権限");
  await viewer.context().close();
});

test("F-LIST-1 全ロールが一覧を閲覧できる", async ({ page, slug, browser, baseURL }) => {
  await createEntry(page, { slug, name: "全員に見える" });
  for (const username of ["admin", "editor", "viewer"]) {
    const reader = await (await browser.newContext({ baseURL: baseURL ?? "" })).newPage();
    await login(reader, username);
    const row = entryRow(reader, slug);
    for (const text of ["全員に見える", slug, "非公開"]) await expect(row).toContainText(text);
    await expect(row.getByRole("cell", { name: "editor" })).toHaveCount(2); // 担当者と更新者
    await expect(row).toHaveAttribute("data-state", "unpublished");
    await expect(row).toHaveAttribute("data-owner", "editor");
    // 行のどこを押しても内容を開ける。
    await row.click();
    await expect(reader.getByTestId("entry-name")).toHaveValue("全員に見える");
    await reader.context().close();
  }
});

test("F-LIST-2/3/4/5 検索・公開状態・並び順・0 件", async ({ page, slug }) => {
  await createEntry(page, { slug: `${slug}-a`, name: "Alpha Config" });
  await createEntry(page, { slug: `${slug}-b`, name: "Beta", published: true });
  const rows = page.getByTestId("entry-row");
  await page.getByTestId("nav-entries").click();
  await expect(rows.first()).toHaveAttribute("data-slug", `${slug}-b`);

  const search = page.getByTestId("entry-search");
  await search.fill(slug.toUpperCase());
  await expect(rows).toHaveCount(2);
  await search.fill("aLPHA conf");
  await expect(rows).toHaveCount(1);
  await expect(rows).toHaveAttribute("data-slug", `${slug}-a`);
  await page.reload();
  await expect(search).toHaveValue("aLPHA conf");
  await expect(rows).toHaveCount(1);

  await search.fill(slug);
  const state = page.getByTestId("entry-state-filter");
  await expect(state.locator("option")).toHaveText([
    "すべて",
    "公開中",
    "非公開",
    "未公開の変更あり",
  ]);
  await state.selectOption("公開中");
  await expect(rows).toHaveCount(1);
  await expect(rows).toHaveAttribute("data-slug", `${slug}-b`);
  await state.selectOption("非公開");
  await expect(rows).toHaveAttribute("data-slug", `${slug}-a`);
  await search.fill(`${slug}-none`);
  await expect(page.getByTestId("entry-list")).toContainText("一致するエントリはありません");

  // 絞り込みを解除して一覧へ戻る。
  await page.getByTestId("nav-entries").click();
  await expect(search).toHaveValue("");
  await expect(state).toHaveValue("");
  await page.goBack();
  await expect(search).toHaveValue(`${slug}-none`);
  await expect(rows).toHaveCount(0);
});

test("SE-2 HTML や script を含む値が解釈されない", async ({ page, slug, request }) => {
  const evil = `<img src=x onerror="window.hacked=1"></script><script>window.hacked=1</script>`;
  await createEntry(page, {
    slug,
    name: evil,
    description: evil,
    body: JSON.stringify(evil),
    published: true,
  });
  for (const path of ["/entries", page.url(), `${page.url()}/history`, "/history"]) {
    await page.goto(path);
    await expect(page.locator("main")).toContainText("onerror");
    expect(await page.evaluate(() => "hacked" in window)).toBe(false);
  }
  const response = await request.get(`/api/public/${slug}`);
  expect(await response.json()).toBe(evil);
  expect(response.headers()["x-content-type-options"]).toBe("nosniff");
});

test("N-6 キーボードだけで作成・公開・削除できる", async ({ page, slug }) => {
  await page.getByTestId("entry-new").focus();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("entry-name")).toBeVisible();
  await page.getByLabel("名前").focus();
  await page.keyboard.type("キーボード");
  for (const text of [slug, "説明", "{}"]) {
    await page.keyboard.press("Tab");
    await page.keyboard.type(text);
  }
  await page.keyboard.press("Tab");
  await expect(page.getByTestId("output-format")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Space");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  const success = page.getByTestId("message-success");
  await expect(success).toBeFocused();
  await expect(page.getByTestId("output-format")).toHaveValue("minified");
  await expect(page.getByTestId("output-envelope")).toBeChecked();
  for (let step = 0; step < 3; step++) await page.keyboard.press("Tab");
  await expect(page.getByTestId("entry-publish")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(success).toContainText("公開しました");
  await expect(success).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByTestId("entry-history")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByTestId("entry-delete")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(success).toContainText("削除しました");
});

test("UX-3 エラー一覧のリンクで該当の入力欄へ移動でき、入力もエラーも消えない", async ({
  page,
  slug,
}) => {
  await page.goto("/entries/new");
  await fillEntry(page, { name: "残る", slug, body: "{" });
  await page.getByTestId("entry-save").click();
  await page.getByTestId("message-error").getByRole("link", { name: "本文" }).click();
  await expect(page.getByTestId("entry-body")).toBeFocused();
  await expect(page.getByTestId("message-error")).toBeVisible();
  await expect(page.getByTestId("entry-name")).toHaveValue("残る");
});

test.describe("ブラウザのスクリプトが動く前の送信", () => {
  test("入力も競合検出も失われない", async ({ page, slug, browser, baseURL }) => {
    await createEntry(page, { slug });
    const url = page.url();
    const context = await browser.newContext({ baseURL: baseURL ?? "", javaScriptEnabled: false });
    const plain = await context.newPage();
    await login(plain, "editor");
    await plain.goto(url);
    await expect(plain.getByTestId("entry-delete")).toBeDisabled();
    await fillEntry(page, { name: "先" });
    await save(page, "version 2");
    await fillEntry(plain, { name: "後", envelope: true, format: "minified" });
    for (let attempt = 0; attempt < 2; attempt++) {
      await plain.getByTestId("entry-save").click();
      await expect(plain.getByTestId("message-error")).toContainText("競合");
      await expect(plain.getByTestId("entry-name")).toHaveValue("後");
      await expect(plain.getByTestId("output-envelope")).toBeChecked();
      await expect(plain.getByTestId("output-format")).toHaveValue("minified");
    }
    await plain.goto(url);
    await expect(plain.getByTestId("entry-name")).toHaveValue("先");
    await context.close();
  });
});

test("UX-6 応答を待つ間は、読み込み中であることを示す", async ({ page }) => {
  await page.route("**/history.data*", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 500));
    await route.continue();
  });
  await page.getByTestId("nav-history").click();
  await expect(page.getByText("読み込み中…")).toBeVisible();
  await expect(page.getByTestId("history-list")).toBeVisible();
  await expect(page.getByText("読み込み中…")).toBeHidden();
});
