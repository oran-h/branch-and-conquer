import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

// Explicit diagnostics for the feature under review, outside the routine gate.
// Example: pnpm test:browser:feature tests/browser/sniper-tower.spec.ts
export default defineConfig({
  ...base,
  testMatch: "**/*.spec.ts",
  testIgnore: [
    "**/smoke.spec.ts",
    "**/production.spec.ts",
    "**/selection-performance.spec.ts",
    "**/complete-match.spec.ts",
    "**/full-match.spec.ts",
  ],
  outputDir: "test-results/feature",
});
