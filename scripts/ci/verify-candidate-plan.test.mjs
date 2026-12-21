import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  buildUntrustedEnv,
  buildVerifyCommands,
  resolvePlaywrightVersion,
  validatePlaywrightVersion,
  validateVerifyInputs,
} from "./verify-candidate-plan.mjs";

const MERGE = "a".repeat(40);
const TREE = "b".repeat(40);

test("validateVerifyInputs enforces repository, PR number, and SHAs", () => {
  const valid = validateVerifyInputs({
    repository: "oran-h/branch-and-conquer",
    prNumber: "42",
    expectedMergeSha: MERGE,
    expectedTreeSha: TREE,
    fullMatch: "true",
  });
  assert.deepEqual(valid, {
    repository: "oran-h/branch-and-conquer",
    prNumber: 42,
    expectedMergeSha: MERGE,
    expectedTreeSha: TREE,
    fullMatch: true,
  });

  assert.throws(
    () =>
      validateVerifyInputs({
        repository: "bad repo",
        prNumber: 1,
        expectedMergeSha: MERGE,
        expectedTreeSha: TREE,
      }),
    /Invalid repository/,
  );
  assert.throws(
    () =>
      validateVerifyInputs({
        repository: "oran-h/branch-and-conquer",
        prNumber: 0,
        expectedMergeSha: MERGE,
        expectedTreeSha: TREE,
      }),
    /Invalid pull request number/,
  );
});

test("validatePlaywrightVersion strips prefix and rejects unsafe version strings", () => {
  assert.equal(validatePlaywrightVersion("^1.56.0"), "1.56.0");
  assert.equal(validatePlaywrightVersion("~1.56.2"), "1.56.2");
  assert.equal(validatePlaywrightVersion("1.56.0"), "1.56.0");
  assert.throws(() => validatePlaywrightVersion("1.56.0 && rm -rf /"));
  assert.throws(() => validatePlaywrightVersion("latest"));

  const syntheticLockfile = [
    "importers:",
    "  .:",
    "    devDependencies:",
    "      '@playwright/test':",
    "        specifier: ^1.56.0",
    "        version: 1.65.0",
  ].join("\n");
  assert.equal(
    resolvePlaywrightVersion({
      lockfileText: syntheticLockfile,
      versionRange: "^1.56.0",
    }),
    "1.65.0",
  );
  const lockfileText = readFileSync("pnpm-lock.yaml", "utf8");
  assert.match(
    resolvePlaywrightVersion({ lockfileText, versionRange: "^1.56.0" }),
    /^\d+\.\d+\.\d+$/,
  );
  assert.equal(
    resolvePlaywrightVersion({ lockfileText: "", versionRange: "^1.56.0" }),
    "1.56.0",
  );
});

test("buildUntrustedEnv exposes only minimal non-secret environment variables", () => {
  const env = buildUntrustedEnv({
    homeDir: "/home/bac-verify",
    pathEnv: "/usr/local/bin:/usr/bin:/bin",
  });
  assert.deepEqual(Object.keys(env).sort(), [
    "CI",
    "COREPACK_ENABLE_DOWNLOAD_PROMPT",
    "FORCE_COLOR",
    "HOME",
    "LANG",
    "PATH",
  ]);
  for (const key of Object.keys(env)) {
    assert.ok(!key.startsWith("GITHUB_"));
    assert.ok(!key.startsWith("ACTIONS_"));
    assert.ok(!key.startsWith("RUNNER_"));
  }
});

test("buildVerifyCommands matches policy suite and includes test:match only when fullMatch is true", () => {
  const base = buildVerifyCommands({ fullMatch: false });
  assert.equal(
    base.some((c) => c.name === "root-script-tests"),
    true,
  );
  assert.equal(
    base.some((c) => c.name === "production-browser-tests"),
    true,
  );
  assert.equal(
    base.some((c) => c.name === "full-match-tests"),
    false,
  );

  const full = buildVerifyCommands({ fullMatch: true });
  assert.equal(
    full.some((c) => c.name === "full-match-tests"),
    true,
  );
});
