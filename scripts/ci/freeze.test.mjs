import assert from "node:assert/strict";
import { test } from "node:test";
import {
  computeNextFreezeState,
  evaluateMainHead,
  freezeBlocks,
  parseFreezeState,
  readFreezeState,
  writeFreezeState,
} from "./freeze.mjs";

const SHA_A = "a".repeat(40);
const SHA_B = "b".repeat(40);
const NOW = "2026-12-03T12:00:00.000Z";

test("parseFreezeState validates strict schema and rejects malformed payloads", () => {
  const active = parseFreezeState(
    JSON.stringify({
      schema: 1,
      frozen: false,
      reason: "Normal operation",
      updatedAt: NOW,
      updatedBy: "oran-h",
    }),
  );
  assert.equal(active.frozen, false);
  assert.equal(active.repair, null);

  assert.throws(() => parseFreezeState("not-json"), /malformed JSON/);
  assert.throws(
    () =>
      parseFreezeState({
        schema: 2,
        frozen: false,
        reason: "ok",
        updatedAt: NOW,
        updatedBy: "oran-h",
      }),
    /unsupported schema/,
  );
  assert.throws(
    () =>
      parseFreezeState({
        schema: 1,
        frozen: false,
        reason: "ok",
        updatedAt: NOW,
        updatedBy: "oran-h",
        repair: { pr: 5, headSha: SHA_A },
      }),
    /only allowed while frozen/,
  );
  assert.throws(
    () =>
      parseFreezeState({
        schema: 1,
        frozen: false,
        reason: "ok",
        updatedAt: NOW,
        updatedBy: "oran-h",
        quarantinedSha: SHA_A,
      }),
    /only allowed while frozen/,
  );
  assert.throws(
    () =>
      parseFreezeState({
        schema: 1,
        frozen: true,
        reason: "broken",
        updatedAt: NOW,
        updatedBy: "oran-h",
        quarantinedSha: "not-a-sha",
      }),
    /quarantinedSha/,
  );
});

test("freezeBlocks fails closed on missing state and allows only exact repair PR and head", () => {
  assert.equal(
    freezeBlocks(null, { prNumber: 1, headSha: SHA_A }).blocked,
    true,
  );

  const unfrozen = computeNextFreezeState(null, "unfreeze", {
    reason: "Active",
    updatedBy: "oran-h",
    now: NOW,
  });
  assert.equal(
    freezeBlocks(unfrozen, { prNumber: 1, headSha: SHA_A }).blocked,
    false,
  );

  const frozen = computeNextFreezeState(unfrozen, "freeze", {
    reason: "Promote failed",
    updatedBy: "cd-production",
    quarantinedSha: SHA_B,
    now: NOW,
  });
  assert.equal(
    freezeBlocks(frozen, { prNumber: 1, headSha: SHA_A }).blocked,
    true,
  );

  const repair = computeNextFreezeState(frozen, "allow-repair", {
    updatedBy: "oran-h",
    repairPr: 42,
    repairHeadSha: SHA_A,
    now: NOW,
  });
  assert.deepEqual(freezeBlocks(repair, { prNumber: 42, headSha: SHA_A }), {
    blocked: false,
    reason: null,
    repairAllowed: true,
  });
  assert.equal(
    freezeBlocks(repair, { prNumber: 42, headSha: SHA_B }).blocked,
    true,
  );
  assert.equal(
    freezeBlocks(repair, { prNumber: 43, headSha: SHA_A }).blocked,
    true,
  );
});

test("allow-repair requires an active freeze", () => {
  const unfrozen = computeNextFreezeState(null, "unfreeze", {
    updatedBy: "oran-h",
    now: NOW,
  });
  assert.throws(
    () =>
      computeNextFreezeState(unfrozen, "allow-repair", {
        updatedBy: "oran-h",
        repairPr: 10,
        repairHeadSha: SHA_A,
        now: NOW,
      }),
    /requires the release lane to be frozen/,
  );
});

test("readFreezeState fails closed when ops-state file is missing and writeFreezeState updates it", async () => {
  let stored = null;
  const stubClient = {
    async getFileContent() {
      return stored;
    },
    async putFileContent(_repo, _path, { content }) {
      stored = { sha: "1".repeat(40), content };
      return { content: { sha: stored.sha } };
    },
  };

  const missing = await readFreezeState(
    stubClient,
    "oran-h/branch-and-conquer",
  );
  assert.equal(missing.exists, false);
  assert.equal(missing.state, null);
  assert.match(missing.error, /fail-closed/);

  const frozen = await writeFreezeState(
    stubClient,
    "oran-h/branch-and-conquer",
    "freeze",
    {
      reason: "Rollback failed",
      updatedBy: "cd-production",
      quarantinedSha: SHA_A,
      now: NOW,
    },
  );
  assert.equal(frozen.frozen, true);

  const loaded = await readFreezeState(stubClient, "oran-h/branch-and-conquer");
  assert.equal(loaded.exists, true);
  assert.equal(loaded.state.quarantinedSha, SHA_A);
});

test("evaluateMainHead prevents stale releases from downgrading main and fails closed on missing ref", () => {
  assert.deepEqual(evaluateMainHead({ object: { sha: SHA_A } }, SHA_A), {
    current: true,
    liveSha: SHA_A,
    expectedSha: SHA_A,
  });
  assert.deepEqual(evaluateMainHead({ object: { sha: SHA_B } }, SHA_A), {
    current: false,
    liveSha: SHA_B,
    expectedSha: SHA_A,
  });
  assert.throws(() => evaluateMainHead(null, SHA_A), /fail-closed/);
});
