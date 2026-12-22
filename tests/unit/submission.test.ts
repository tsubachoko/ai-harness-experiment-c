import { afterEach, describe, expect, it, vi } from "vitest";
import type { FailedSubmission } from "../../app/domain/errors.ts";
import { handleSubmission } from "../../app/server/http/forms.server.ts";

afterEach(() => vi.restoreAllMocks());

describe("ST-1/ST-5 想定外の例外", () => {
  it("内部情報もパスワードも出さず、入力を保ったまま失敗を返す", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const body = new URLSearchParams({ name: "入力", password: "secret-value" });
    const request = new Request("http://localhost/", { method: "POST", body });
    const result = await handleSubmission(request, () => {
      throw new Error("SQLITE_FULL: /srv/data/cms.sqlite");
    });
    const { data, init } = result as { data: FailedSubmission; init: ResponseInit };
    expect(init.status).toBe(500);
    expect(data.failure.message).toContain("もう一度");
    expect(data.values?.name).toBe("入力");
    expect(JSON.stringify(data)).not.toMatch(/secret-value|SQLITE|\/srv/);
    expect(log).toHaveBeenCalledOnce();
    expect(JSON.stringify(log.mock.calls)).not.toContain("secret-value");
  });
});
