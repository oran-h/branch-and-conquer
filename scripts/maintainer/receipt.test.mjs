import { test } from "node:test";
import assert from "node:assert/strict";
import {
  matchingReceipt,
  MARKER,
  MAINTAINER_ID,
  REQUIRED,
  REPOSITORY,
} from "./receipt.mjs";
import { requirementsFor, requirementsDigest } from "./policy.mjs";

const pr = {
  number: 20,
  state: "open",
  draft: false,
  head: { sha: "a".repeat(40) },
  base: { ref: "main", sha: "b".repeat(40) },
  merge_commit_sha: "c".repeat(40),
};
const tree = "d".repeat(40);
const receipt = {
  schema: 1,
  policyVersion: 6,
  requirementsDigest: requirementsDigest(requirementsFor([])),
  repository: REPOSITORY,
  pr: 20,
  head: pr.head.sha,
  base: pr.base.sha,
  merge: pr.merge_commit_sha,
  tree,
  buildDigest: "e".repeat(64),
  logDigest: "f".repeat(64),
  completedAt: "2026-11-10T12:00:00Z",
  reviewed: true,
  checks: REQUIRED.map((command) => ({ command, exitCode: 0, seconds: 1 })),
};
function comment(value = receipt, user = MAINTAINER_ID) {
  return {
    user: { id: user },
    unedited: true,
    body: `${MARKER}\n\n\`\`\`json\n${JSON.stringify(value)}\n\`\`\``,
  };
}

test("only the complete maintainer receipt for the current merge passes", () => {
  assert.ok(matchingReceipt(pr, tree, [comment()]));
  assert.equal(matchingReceipt(pr, tree, [comment(receipt, 42)]), null);
  assert.equal(
    matchingReceipt({ ...pr, draft: true }, tree, [comment()]),
    null,
  );
  for (const field of ["head", "base", "merge", "tree"]) {
    assert.equal(
      matchingReceipt(pr, tree, [
        comment({ ...receipt, [field]: "0".repeat(40) }),
      ]),
      null,
    );
  }
});

test("an ordinary green suite cannot replace a required complete match, including skipped matches", () => {
  const requirements = requirementsFor([
    {
      filename: "packages/simulation/src/systems/combat.ts",
      status: "modified",
      patch: "@@ -1 +1 @@\n-export const RANGE = 4;\n+export const RANGE = 5;",
    },
  ]);
  const value = {
    ...receipt,
    requirementsDigest: requirementsDigest(requirements),
  };
  assert.equal(matchingReceipt(pr, tree, [comment(value)], requirements), null);
  value.checks = requirements.commands.map((command) => ({
    command,
    exitCode: 0,
    seconds: 1,
  }));
  value.fullMatch = true;
  assert.equal(matchingReceipt(pr, tree, [comment(value)], requirements), null);
  value.matchEvidence = { passedTests: 1, reportDigest: "1".repeat(64) };
  assert.ok(matchingReceipt(pr, tree, [comment(value)], requirements));
  value.matchEvidence.passedTests = 0;
  assert.equal(matchingReceipt(pr, tree, [comment(value)], requirements), null);
});
test("control review must identify the exact current head, base, merge, tree and policy", () => {
  const requirements = requirementsFor([
    { filename: "apps/web/vite.config.ts" },
  ]);
  const proof = {
    head: pr.head.sha,
    base: pr.base.sha,
    merge: pr.merge_commit_sha,
    tree,
    requirementsDigest: requirementsDigest(requirements),
    reviewDigest: "2".repeat(64),
    reviewedAt: "2026-11-10T12:00:00Z",
    authority: "existing-project-maintenance",
  };
  const value = {
    ...receipt,
    requirementsDigest: requirementsDigest(requirements),
    fullMatch: true,
    checks: requirements.commands.map((command) => ({
      command,
      exitCode: 0,
      seconds: 1,
    })),
    matchEvidence: { passedTests: 1, reportDigest: "3".repeat(64) },
  };
  assert.equal(matchingReceipt(pr, tree, [comment(value)], requirements), null);
  assert.ok(
    matchingReceipt(
      pr,
      tree,
      [comment({ ...value, controlReview: proof })],
      requirements,
    ),
  );
  for (const field of ["head", "base", "merge", "tree", "requirementsDigest"])
    assert.equal(
      matchingReceipt(
        pr,
        tree,
        [
          comment({
            ...value,
            controlReview: { ...proof, [field]: "0".repeat(40) },
          }),
        ],
        requirements,
      ),
      null,
    );
  assert.equal(
    matchingReceipt(
      pr,
      tree,
      [comment({ ...value, policyVersion: 1, controlReview: proof })],
      requirements,
    ),
    null,
  );
});
test("missing, failed, or unreviewed checks fail closed", () => {
  assert.equal(
    matchingReceipt(pr, tree, [{ ...comment(), unedited: false }]),
    null,
  );
  assert.equal(
    matchingReceipt(pr, tree, [{ ...comment(), unedited: undefined }]),
    null,
  );
  assert.equal(
    matchingReceipt(pr, tree, [
      comment({ ...receipt, checks: receipt.checks.slice(1) }),
    ]),
    null,
  );
  assert.equal(
    matchingReceipt(pr, tree, [
      comment({
        ...receipt,
        checks: receipt.checks.map((c) => ({ ...c, exitCode: 1 })),
      }),
    ]),
    null,
  );
  assert.equal(
    matchingReceipt(pr, tree, [comment({ ...receipt, reviewed: false })]),
    null,
  );
  assert.equal(
    matchingReceipt(pr, tree, [
      {
        user: { id: MAINTAINER_ID },
        body: `${MARKER}\n\`\`\`json\n{bad\n\`\`\``,
      },
    ]),
    null,
  );
});

test("a receipt cannot bypass the combined browser budget or omit timing evidence", () => {
  for (const seconds of [601, undefined, NaN, -1]) {
    const checks = receipt.checks.map((check) =>
      check.command === "pnpm test:production" ? { ...check, seconds } : check,
    );
    assert.equal(
      matchingReceipt(pr, tree, [comment({ ...receipt, checks })]),
      null,
    );
  }
});

test("the doubled 600-second boundary passes, but 601 seconds and old-policy receipts do not", () => {
  const timed = (seconds) => ({
    ...receipt,
    checks: receipt.checks.map((check) =>
      check.command === "pnpm test:production" ? { ...check, seconds } : check,
    ),
  });
  assert.ok(matchingReceipt(pr, tree, [comment(timed(600))]));
  assert.equal(matchingReceipt(pr, tree, [comment(timed(601))]), null);
  assert.equal(
    matchingReceipt(pr, tree, [comment({ ...receipt, policyVersion: 4 })]),
    null,
  );
});
