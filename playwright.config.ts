import { defineConfig, type ReporterDescription } from "@playwright/test";

export function browserReporters(run: string): ReporterDescription[] {
  return [
    [process.env.CI ? "dot" : "list"],
    ["json", { outputFile: "output/playwright/" + run + "-report.json" }],
  ];
}

export default defineConfig({
  reporter: browserReporters(
    process.env.RUN_FULL_MATCH === "1" ? "match" : "development",
  ),
  testDir: "./tests/browser",
  outputDir: "test-results/development",
  testIgnore: "**/production.spec.ts",
  fullyParallel: false,
  // One software WebGL browser plus its driver shares the two-CPU container.
  // Run both viewport projects sequentially; retain original assertion budgets.
  workers: 1,
  use: {
    baseURL: "http://127.0.0.1:5173",
    // Exercise the supported GPU API in isolated/headless environments too.
    launchOptions: {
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
      // The autoplay fixture uses plain HTML. State equality is checked once on desktop.
      grepInvert: [/\bmatch-controls\.spec\.ts\b/, /@single-viewport\b/],
      use: { browserName: "chromium", viewport: { width: 1920, height: 1080 } },
    },
  ],
  webServer: {
    command: "pnpm dev --host 127.0.0.1",
    url: "http://127.0.0.1:5173",
    reuseExistingServer: !process.env.CI,
  },
});
