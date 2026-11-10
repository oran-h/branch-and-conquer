const protectedPaths = [
  ".github/",
  "scripts/maintainer/",
  "AGENTS.md",
  "CONTRIBUTING.md",
  "docs/maintainer-workflow.md",
  "wrangler.jsonc",
  ".npmrc",
  ".nvmrc",
  "package.json",
  "pnpm-lock.yaml",
  "pnpm-workspace.yaml",
  "playwright.config.ts",
  "playwright.production.config.ts",
  "vitest.config.ts",
  "eslint.config.js",
  "tsconfig.json",
  ".prettierignore",
  "scripts/capture-production.mjs",
  "scripts/publish-game-history.mjs",
  "scripts/game-history.mjs",
  "scripts/verify-deployment.mjs",
];
export function instructorChanges(files) {
  return files
    .filter((file) =>
      [file.filename, file.previous_filename].some(
        (path) =>
          path &&
          protectedPaths.some((protectedPath) =>
            protectedPath.endsWith("/")
              ? path.startsWith(protectedPath)
              : path === protectedPath,
          ),
      ),
    )
    .map((file) => file.filename);
}
