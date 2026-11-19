import { defineConfig } from "@playwright/test";
export default defineConfig({
  // Instructor-directed ×2 ceilings; successful checks finish immediately.
  timeout: 60000,
  expect: { timeout: 10000 },
  testDir: "./tests/browser",
  outputDir: "test-results/development",
  testMatch: "**/smoke.spec.ts",
  fullyParallel: false,
  // One software WebGL browser plus its driver shares the two-CPU container.
  // Run both viewport projects sequentially; use the doubled assertion budgets.
  workers: 1,
  use: {
    baseURL: "http://127.0.0.1:5173",
    // Exercise the supported GPU API in isolated/headless environments too.
    launchOptions: {
      timeout: 60000,
      args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
    },
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "desktop",
      use: { browserName: "chromium", viewport: { width: 1366, height: 768 } },
    },
    {
      name: "large-desktop",
      use: { browserName: "chromium", viewport: { width: 1920, height: 1080 } },
    },
  ],
  webServer: {
    timeout: 120000,
    command: "pnpm dev --host 127.0.0.1",
    url: "http://127.0.0.1:5173",
    reuseExistingServer: !process.env.CI,
  },
});
