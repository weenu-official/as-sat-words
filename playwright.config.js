// End-to-end tests run the real app against tests/browser/fake-supabase.js (never the production project).
// Run: npx playwright test   (Chromium and WebKit, phone-sized screen)
const { defineConfig, devices } = require("@playwright/test");
module.exports = defineConfig({
  testDir: "tests/e2e",
  timeout: 60000,
  retries: 0,
  reporter: [["list"]],
  use: { baseURL: "http://localhost:4173", viewport: { width: 375, height: 812 }, hasTouch: true },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 375, height: 812 }, hasTouch: true } },
    { name: "webkit", use: { ...devices["Desktop Safari"], viewport: { width: 375, height: 812 }, hasTouch: true } },
  ],
  webServer: { command: "node tests/e2e/server.js 4173", port: 4173, reuseExistingServer: false, timeout: 60000 },
});
