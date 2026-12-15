import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const UI_PATH_PREFIXES = [
  "apps/web/",
  "packages/shared/",
  "packages/content/",
  "packages/simulation/",
  "packages/computer-ai/",
  "tests/browser/",
  "tools/art-registry/",
  "tools/render-studio/",
  "tools/sprite-baker/",
];

const UI_EXACT_PATHS = new Set([
  "playwright.config.ts",
  "playwright.feature.config.ts",
  "playwright.production.config.ts",
]);

export function isUiRelevantPath(filePath) {
  if (typeof filePath !== "string" || !filePath.trim()) return false;
  const normalized = filePath.trim().replaceAll("\\", "/");
  if (UI_EXACT_PATHS.has(normalized)) return true;
  return UI_PATH_PREFIXES.some((prefix) => normalized.startsWith(prefix));
}

export function hasUiRelevantChanges(files) {
  return Array.isArray(files) && files.some((file) => isUiRelevantPath(file));
}

function main() {
  const baseRef = process.argv[2] ?? "HEAD^1";
  const headRef = process.argv[3] ?? "HEAD";
  const diffOut = execFileSync(
    "git",
    ["diff", "--name-only", baseRef, headRef],
    { encoding: "utf8" },
  );
  const changed = diffOut
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const runUi = hasUiRelevantChanges(changed);
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(
      process.env.GITHUB_OUTPUT,
      `run_ui=${runUi ? "true" : "false"}\n`,
      "utf8",
    );
  }
  console.log(
    JSON.stringify({
      changedFiles: changed.length,
      runUiScreenshots: runUi,
    }),
  );
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main();
}
