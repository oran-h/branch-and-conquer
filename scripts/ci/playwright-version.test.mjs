import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { readPlaywrightVersion } from "./playwright-version.mjs";

test("readPlaywrightVersion resolves the pinned @playwright/test version from the workspace", () => {
  const version = readPlaywrightVersion(process.cwd());
  assert.match(version, /^\d+\.\d+\.\d+$/);
  assert.equal(version, "1.65.0");
});

test("playwright-version CLI writes version output to GITHUB_OUTPUT", () => {
  const dir = mkdtempSync(join(tmpdir(), "pw-ver-"));
  const outPath = join(dir, "github-output.txt");
  try {
    const stdout = execFileSync(
      process.execPath,
      ["scripts/ci/playwright-version.mjs"],
      {
        encoding: "utf8",
        env: { ...process.env, GITHUB_OUTPUT: outPath },
      },
    ).trim();
    assert.equal(stdout, "1.65.0");
    assert.equal(readFileSync(outPath, "utf8"), "version=1.65.0\n");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
