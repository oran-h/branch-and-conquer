import { createHash } from "node:crypto";
import { suspiciousFindings } from "./suspicious.mjs";

export const POLICY_VERSION = 7;
export const REPOSITORY = "oran-h/branch-and-conquer";
export const MAINTAINER_ID = 229341262;
export const REQUIRED = [
  "pnpm check",
  "node --test scripts/*.test.mjs",
  "node --test scripts/maintainer/*.test.mjs",
  "node --test scripts/ci/*.test.mjs",
  "pnpm test:production",
];
const controlFiles = new Set([
  "AGENTS.md",
  "CONTRIBUTING.md",
  // Platform startup/support only. Gameplay remains contributor-owned.
  "apps/web/src/main.ts",
  "apps/web/src/game/create-renderer.ts",
  "apps/web/src/game/renderer-support.ts",
  ".npmrc",
  ".nvmrc",
  "pnpm-lock.yaml",
  "pnpm-workspace.yaml",
  ".prettierignore",
  // Full-skirmish test harness maintenance; simulation implementation stays contributor-owned.
  "packages/testing/src/opponent.test.ts",
  // Maintainer-directed removal of duplicate full-match test workloads.
  "packages/testing/src/supply-drops.test.ts",
  "scripts/capture-production.mjs",
  "scripts/publish-game-history.mjs",
  "scripts/game-history.mjs",
  "scripts/vercel-cd.mjs",
  "scripts/vercel-output.mjs",
  "scripts/vercel-previous.mjs",
  "scripts/verify-live.mjs",
  "scripts/test-match.mjs",
  "tests/browser/smoke.spec.ts",
  "tests/browser/complete-match.spec.ts",
  "tests/browser/match-controls.ts",
  "tests/browser/match-controls.spec.ts",
]);
function pathsFor(files) {
  return [
    ...new Set(
      files.flatMap((file) =>
        [file.filename, file.previous_filename].filter(Boolean),
      ),
    ),
  ].sort();
}
export function isControl(path) {
  return (
    controlFiles.has(path) ||
    path.startsWith(".github/") ||
    path.startsWith(".agents/") ||
    path.startsWith("scripts/maintainer/") ||
    path.startsWith("scripts/ci/") ||
    path.startsWith("scripts/kb/") ||
    /(^|\/)(package\.json|wrangler\.(jsonc?|toml)|vercel\.json|(?:vite|vitest|playwright|eslint)\.config\.[^/]+|playwright\.[^/]+\.config\.[^/]+|tsconfig(?:\.[^/]+)?\.json|\.npmrc|\.nvmrc)$/.test(
      path,
    )
  );
}
export function controlChanges(files) {
  return pathsFor(files).filter(isControl);
}
export function requirementsFor(files) {
  const paths = pathsFor(files);
  const fullMatch = paths.some(
    (path) =>
      path.startsWith("packages/") ||
      (path.startsWith("apps/web/src/") && /\.[cm]?[jt]sx?$/.test(path)) ||
      path === "apps/web/index.html" ||
      path === "tests/browser/full-match.spec.ts" ||
      path === "tests/browser/complete-match.spec.ts" ||
      path === "tests/browser/match-controls.ts" ||
      path === "tests/browser/match-controls.spec.ts" ||
      path === "scripts/test-match.mjs" ||
      /(^|\/)(package\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml|(?:vite|vitest|playwright)\.[^/]*config\.[^/]+|tsconfig(?:\.[^/]+)?\.json)$/.test(
        path,
      ),
  );
  return {
    policyVersion: POLICY_VERSION,
    fullMatch,
    browserBudgetSeconds: 600,
    controls: controlChanges(files),
    suspicious: suspiciousFindings(files),
    commands: [...REQUIRED, ...(fullMatch ? ["pnpm test:match"] : [])],
  };
}
export function needsControlReview(requirements) {
  return requirements.controls.length > 0 || requirements.suspicious.length > 0;
}
export function requirementsDigest(requirements) {
  return createHash("sha256")
    .update(JSON.stringify(requirements))
    .digest("hex");
}
export function maintenanceOnly(files) {
  const paths = pathsFor(files);
  return (
    paths.length > 0 &&
    paths.every(
      (path) =>
        isControl(path) ||
        /^packages\/testing\/src\/[a-z0-9-]+\.test\.ts$/.test(path) ||
        /^(docs\/|scripts\/|tests\/)/.test(path) ||
        ["README.md", "LICENSE", "ASSETS.md", ".gitignore"].includes(path),
    )
  );
}
export function matchingControlReview(review, pr, tree, requirements) {
  return Boolean(
    review &&
    review.head === pr.head.sha &&
    review.base === pr.base.sha &&
    review.merge === pr.merge_commit_sha &&
    review.tree === tree &&
    review.requirementsDigest === requirementsDigest(requirements) &&
    /^[a-f0-9]{64}$/.test(review.reviewDigest ?? "") &&
    Number.isFinite(Date.parse(review.reviewedAt)) &&
    review.authority === "existing-project-maintenance",
  );
}

/** Combined required browser wall time, including server/browser startup. */
export function browserTiming(checks, fullMatch = false) {
  const commands = [
    "pnpm test:production",
    ...(fullMatch ? ["pnpm test:match"] : []),
  ];
  let seconds = 0;
  for (const command of commands) {
    const matches = checks.filter((check) => check.command === command);
    if (
      matches.length !== 1 ||
      matches[0].exitCode !== 0 ||
      !Number.isFinite(matches[0].seconds) ||
      matches[0].seconds < 0
    )
      throw new Error(`Missing or invalid browser timing for ${command}`);
    seconds += matches[0].seconds;
  }
  if (seconds > 600)
    throw new Error(`Required browser checks took ${seconds}s; budget is 600s`);
  return { seconds, budgetSeconds: 600, commands };
}
