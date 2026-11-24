import { defineConfig } from "@playwright/test";
import base from "./playwright.production.config";

// Retains the strict diagnostic at both production viewport sizes, outside routine smoke.
export default defineConfig({
  ...base,
  testMatch: "**/selection-performance.spec.ts",
  outputDir: "test-results/production-performance",
});
