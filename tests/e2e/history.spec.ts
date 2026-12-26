import { createEntry, createUser, expect, fillEntry, login, save, test } from "./fixtures.ts";

test("F-HIST-1/3 エントリの履歴だけを新しい順に、変更前後の値とともに表示する", async ({
  page,
  slug,
}) => {
  await login(page, "editor");
  await createEntry(page, { slug: `${slug}-other` });
  await createEntry(page, { slug, name: "旧名" });
  await fillEntry(page, { name: "新名", envelope: true });
  await save(page, "version 2");
  await page.getByTestId("entry-history").click();
  const rows = page.getByTestId("history-row");
  await expect(rows).toHaveCount(2);
  for (const text of ["更新", "editor", "エントリ", slug, "version 2"])
    await expect(rows.first()).toContainText(text);
  await rows.first().getByText("詳細（2 項目）").click();
  const name = rows.first().getByRole("row", { name: "名前" });
  await expect(name).toContainText("旧名");
  await expect(name).toContainText("新名");
  await expect(rows.last()).toContainText("作成");
  await rows.first().getByRole("link", { name: "全文を表示" }).click();
  await expect(page.getByRole("heading", { name: "変更の詳細" })).toBeVisible();
  await expect(page.getByRole("row", { name: "エンベロープ" })).toContainText("true");
});

test("F-HIST-2 種別・識別子・操作者で絞り込める", async ({ page, slug }) => {
  await login(page, "admin");
  const username = slug.replace(/-/g, "_").slice(-32);
  await createUser(page, username, "viewer", "hidden-password");
  await createEntry(page, { slug });
  await fillEntry(page, { slug: `${slug}-2` });
  await save(page, "version 2");
  await page.getByTestId("nav-history").click();
  const rows = page.getByTestId("history-row");
  await expect(rows.first()).toContainText(`${slug} → ${slug}-2`);

  await page.getByTestId("history-target-filter").fill(slug);
  await expect(rows).toHaveCount(2);
  await page.getByTestId("history-target-filter").fill(username);
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText("ユーザー");
  await page.getByTestId("history-type-filter").selectOption("entry");
  await expect(page.getByText("該当する変更履歴はありません")).toBeVisible();
  await page.getByTestId("history-target-filter").fill("");
  await page.getByTestId("history-type-filter").selectOption("user");
  await page.getByTestId("history-actor-filter").selectOption("admin");
  await expect(rows.first()).toContainText(username);
  await expect(rows.filter({ hasText: "(system)" })).toHaveCount(0);
  expect(await page.content()).not.toContain("hidden-password");
});

test("F-HIST-4 過去の時点に復元し、新しい version と「復元」の履歴が残る", async ({
  page,
  slug,
  dialogs,
  request,
}) => {
  await login(page, "editor");
  await createEntry(page, { slug, name: "一", body: "1", published: true });
  await fillEntry(page, { name: "二", body: "2", format: "minified" });
  await save(page, "version 2");
  await page.getByTestId("entry-history").click();
  await page.getByTestId("history-row").last().getByTestId("history-restore").click();
  await expect(page.getByTestId("message-success")).toContainText("復元しました（version 3");
  expect(dialogs.at(-1)).toContain("新しい version として保存");
  await expect(page.getByTestId("entry-name")).toHaveValue("一");
  await expect(page.getByTestId("output-format")).toHaveValue("pretty");
  // 公開中のまま、配信される本文は公開した時点のもの（F-PUB-6）。
  await expect(page.getByTestId("entry-public-state")).toHaveAttribute("data-state", "stale");
  expect(await (await request.get(`/api/public/${slug}`)).text()).toBe("1");
  await page.getByTestId("entry-history").click();
  await expect(page.getByTestId("history-row").first()).toContainText("復元");
});

test("F-HIST-4 削除済みを履歴一覧から復元できる。slug が再利用済みなら理由を示して拒否する", async ({
  page,
  slug,
}) => {
  await login(page, "editor");
  await createEntry(page, { slug, name: "消える" });
  const remove = async () => {
    await page.getByTestId("entry-delete").click();
    await expect(page.getByTestId("message-success")).toContainText("削除しました");
  };
  await remove();
  await createEntry(page, { slug, name: "後継" });
  const successor = page.url();

  await page.goto(`/history?target=${slug}`);
  const deletion = page.getByTestId("history-row").filter({ hasText: "削除" });
  await deletion.getByTestId("history-restore").click();
  await expect(page.getByTestId("message-error")).toContainText("別のエントリで使われている");

  await page.goto(successor);
  await remove();
  await page.goto(`/history?target=${slug}`);
  await deletion.last().getByTestId("history-restore").click();
  await expect(page.getByTestId("message-success")).toContainText("非公開");
  await expect(page.getByTestId("entry-name")).toHaveValue("消える");
});

test("表示後に変更されたエントリの復元は競合になり、そのまま再試行できる", async ({
  page,
  slug,
  context,
}) => {
  await login(page, "editor");
  await createEntry(page, { slug, name: "元" });
  const other = await context.newPage();
  await other.goto(page.url());
  await page.getByTestId("entry-history").click();
  await expect(page.getByTestId("history-row")).toHaveCount(1);
  await fillEntry(other, { name: "割り込み" });
  await save(other, "version 2");
  await page.getByTestId("history-restore").click();
  await expect(page.getByTestId("message-error")).toContainText("競合");
  await expect(page.getByTestId("history-row")).toHaveCount(2);
  await page.getByTestId("history-restore").last().click();
  await expect(page.getByTestId("message-success")).toContainText("version 3");
});
