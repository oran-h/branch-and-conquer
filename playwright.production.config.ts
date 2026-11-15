import { defineConfig } from "@playwright/test";
import base, { browserReporters } from "./playwright.config";

export default defineConfig({
  ...base,
  reporter: browserReporters(
    process.env.BAC_BASE_URL ? "hosted" : "production",
  ),
  // Exercise all bundled and hosted startup checks at both supported sizes.
  projects: base.projects?.map((project) => ({ ...project, grep: /.*/ })),
  grepInvert: [],
  testIgnore: [],
  outputDir: "test-results/production",
  testMatch: ["**/production.spec.ts", "**/renderer-support.spec.ts"],
  use: {
    ...base.use,
    baseURL: process.env.BAC_BASE_URL || "http://127.0.0.1:4173",
  },
  webServer: process.env.BAC_BASE_URL
    ? undefined
    : {
        command: "pnpm preview --host 127.0.0.1 --port 4173 --strictPort",
        url: "http://127.0.0.1:4173",
        reuseExistingServer: !process.env.CI,
      },
});
