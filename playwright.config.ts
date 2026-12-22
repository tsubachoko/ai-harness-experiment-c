import { defineConfig, devices } from "@playwright/test";

/** 各ワーカーが専用のサーバーとデータを持つ（tests/e2e/fixtures.ts）。事前に npm run build が必要。 */
export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  workers: 4,
  timeout: 30_000,
  expect: { timeout: 5_000 },
  reporter: [["list"]],
  use: { ...devices["Desktop Chrome"], locale: "ja-JP", trace: "retain-on-failure" },
});
