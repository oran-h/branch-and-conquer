import assert from "node:assert/strict";
import { test } from "node:test";
import {
  evaluateNightlyGate,
  fetchLastSuccessfulWorkflowSha,
} from "./nightly-gate.mjs";

const SHA_A = "a".repeat(40);
const SHA_B = "b".repeat(40);

test("evaluateNightlyGate skips only when main matches last green SHA and forceRun is false", () => {
  assert.deepEqual(
    evaluateNightlyGate({ currentSha: SHA_A, lastGreenSha: null }),
    {
      shouldRun: true,
      reason: "no-prior-green-run",
      currentSha: SHA_A,
      lastGreenSha: null,
    },
  );
  assert.deepEqual(
    evaluateNightlyGate({ currentSha: SHA_A, lastGreenSha: SHA_A }),
    {
      shouldRun: false,
      reason: "main-unchanged",
      currentSha: SHA_A,
      lastGreenSha: SHA_A,
    },
  );
  assert.deepEqual(
    evaluateNightlyGate({
      currentSha: SHA_A,
      lastGreenSha: SHA_A,
      forceRun: "true",
    }),
    {
      shouldRun: true,
      reason: "manual-force",
      currentSha: SHA_A,
      lastGreenSha: SHA_A,
    },
  );
  assert.deepEqual(
    evaluateNightlyGate({ currentSha: SHA_B, lastGreenSha: SHA_A }),
    {
      shouldRun: true,
      reason: "main-advanced",
      currentSha: SHA_B,
      lastGreenSha: SHA_A,
    },
  );
});

test("fetchLastSuccessfulWorkflowSha parses green run head_sha and handles 404 gracefully", async () => {
  const found = await fetchLastSuccessfulWorkflowSha({
    repository: "oran-h/branch-and-conquer",
    token: "dummy",
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      json: async () => ({ workflow_runs: [{ head_sha: SHA_A }] }),
    }),
  });
  assert.equal(found, SHA_A);

  const missing = await fetchLastSuccessfulWorkflowSha({
    repository: "oran-h/branch-and-conquer",
    fetchImpl: async () => ({
      ok: false,
      status: 404,
      statusText: "Not Found",
      json: async () => ({}),
    }),
  });
  assert.equal(missing, null);
});
