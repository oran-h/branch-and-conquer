import { test } from "node:test";
import assert from "node:assert/strict";
import { candidateEvidenceMatches } from "./candidate-evidence.mjs";
import { requirementsFor, requirementsDigest } from "./policy.mjs";

test("inherited evidence binds every tested identity and requires every successful check", () => {
  const requirements = requirementsFor([
    { filename: "apps/web/src/feature.ts" },
  ]);
  const result = {
    passed: true,
    pr: 1,
    head: "c".repeat(40),
    base: "d".repeat(40),
    merge: "a".repeat(40),
    tree: "e".repeat(40),
    buildDigest: "a".repeat(64),
    logDigest: "b".repeat(64),
    harnessDigest: "c".repeat(64),
    imageId: "image",
    requirementsDigest: requirementsDigest(requirements),
    completedAt: new Date().toISOString(),
    fullMatch: true,
    checks: requirements.commands.map((command) => ({
      command,
      exitCode: 0,
      seconds: 1,
    })),
  };
  const matches = (proof, tested = result) =>
    candidateEvidenceMatches(
      proof,
      tested,
      requirements,
      result.harnessDigest,
      result.imageId,
    );
  assert.equal(matches(result), true);
  for (const key of [
    "pr",
    "head",
    "base",
    "merge",
    "tree",
    "buildDigest",
    "logDigest",
    "harnessDigest",
    "imageId",
    "requirementsDigest",
    "completedAt",
  ])
    assert.equal(matches({ ...result, [key]: "changed" }), false, key);
  for (const tested of [
    { ...result, passed: false },
    { ...result, fullMatch: false },
    { ...result, checks: result.checks.slice(1) },
    { ...result, checks: [...result.checks, result.checks.at(-1)] },
    { ...result, evidenceOrigin: {} },
  ])
    assert.equal(matches(result, tested), false);
});
