import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./tests/gas/e2e",
  workers: 1,
  fullyParallel: false,
  timeout: 90000,
  expect: { timeout: 20000 },
  reporter: [
    ["list"],
    ["html", { outputFolder: "playwright-report/gas", open: "never" }],
  ],
  use: {
    baseURL: "http://127.0.0.1:4313",
    channel: "chrome",
    headless: true,
    viewport: { width: 390, height: 844 },
    locale: "zh-TW",
    timezoneId: "Asia/Taipei",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  webServer: {
    command:
      "GAS_PREVIEW_PORT=4313 GAS_PREVIEW_DATA=test-results/gas-e2e-data GAS_PREVIEW_TRAINING=1 node --import tsx scripts/gas-preview.mjs",
    url: "http://127.0.0.1:4313/health",
    reuseExistingServer: false,
    timeout: 30000,
  },
});
