import { test } from "node:test";
import assert from "node:assert/strict";
import {
  matchingReceipt,
  MARKER,
  MAINTAINER_ID,
  REQUIRED,
  REPOSITORY,
} from "./receipt.mjs";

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
  checks: REQUIRED.map((command) => ({ command, exitCode: 0 })),
};
function comment(value = receipt, user = MAINTAINER_ID) {
  return {
    user: { id: user },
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
test("missing, failed, or unreviewed checks fail closed", () => {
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
