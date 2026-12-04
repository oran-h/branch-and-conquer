import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  IntegrationLedger,
  emptyIntegration,
  assertMayVerifyMain,
  verifiedIntegration,
  failedIntegration,
  pendingIntegration,
  unavailableIntegration,
  assertHealthyMain,
} from "./integration-state.mjs";
import {
  emptyRelease,
  assertMayMerge,
  freezeRelease,
} from "./release-state.mjs";

const revision = "a".repeat(40),
  next = "b".repeat(40),
  tree = "c".repeat(40);
const proof = {
  main: revision,
  passed: true,
  buildDigest: "d".repeat(64),
  logDigest: "e".repeat(64),
  harnessDigest: "f".repeat(64),
  requirementsDigest: "0".repeat(64),
  imageId: "sha256:1",
  completedAt: "2026-11-16T00:00:00Z",
};

test("unknown, pending, different-revision and different-tree main cannot authorize integration", () => {
  const initial = emptyIntegration();
  assert.throws(() => assertHealthyMain(initial, revision, tree), /unverified/);
  assert.throws(
    () =>
      assertHealthyMain(
        pendingIntegration(initial, revision, tree),
        revision,
        tree,
      ),
    /unverified/,
  );
  const healthy = verifiedIntegration(initial, revision, tree, proof);
  assertHealthyMain(healthy, revision, tree);
  assert.throws(() => assertHealthyMain(healthy, next, tree), /unverified/);
  assert.throws(() => assertHealthyMain(healthy, revision, next), /unverified/);
  assert.throws(
    () =>
      verifiedIntegration(initial, revision, tree, { ...proof, main: next }),
    /evidence/,
  );
  assert.throws(
    () =>
      verifiedIntegration(initial, revision, tree, { ...proof, passed: false }),
    /evidence/,
  );
});

test("release/capture failures do not replace independent main health; deliberate holds still stop integration", () => {
  const healthy = verifiedIntegration(
    emptyIntegration(),
    revision,
    tree,
    proof,
  );
  const release = freezeRelease(
    emptyRelease(),
    revision,
    "Provider failed after local verification",
    true,
  );
  assertMayMerge(release);
  assertMayVerifyMain(healthy, release, revision);
  assertHealthyMain(healthy, revision, tree);
  assert.throws(
    () => assertMayVerifyMain(emptyIntegration(), release, revision),
    /Quarantined/,
  );
  const operator = freezeRelease(release, revision, "Maintainer hold");
  assert.throws(() => assertMayMerge(operator), /operator hold/);
  assert.throws(() => assertMayMerge(operator, true), /operator hold/);
});

test("failed main remains blocked across restarts and only a different verified repair restores integration", (t) => {
  const directory = mkdtempSync(join(tmpdir(), "bac-integration-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const ledger = new IntegrationLedger(directory);
  ledger.save(
    "failed",
    failedIntegration(
      ledger.state,
      revision,
      "A native input regression failed",
    ),
  );
  const reloaded = new IntegrationLedger(directory);
  assert.throws(
    () => assertMayVerifyMain(reloaded.state, emptyRelease(), revision),
    /Quarantined/,
  );
  assert.throws(
    () => verifiedIntegration(reloaded.state, revision, tree, proof),
    /Quarantined/,
  );
  assert.throws(
    () => assertHealthyMain(reloaded.state, revision, tree),
    /broken/,
  );
  assertMayMerge(emptyRelease(), true, true);
  assert.throws(() => assertMayMerge(emptyRelease(), true), /recorded/);
  assertMayVerifyMain(reloaded.state, emptyRelease(), next);
  reloaded.save(
    "repaired",
    verifiedIntegration(reloaded.state, next, tree, { ...proof, main: next }),
  );
  assertHealthyMain(new IntegrationLedger(directory).state, next, tree);
  assert.deepEqual(reloaded.state.quarantined, [revision]);
});
test("a transient verifier outage retains prior proof without authorizing integration until revalidated", (t) => {
  const directory = mkdtempSync(join(tmpdir(), "bac-integration-unavailable-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const ledger = new IntegrationLedger(directory);
  const healthy = verifiedIntegration(ledger.state, revision, tree, proof);
  const release = freezeRelease(
    emptyRelease(),
    revision,
    "Provider failure",
    true,
  );
  ledger.save(
    "unavailable",
    unavailableIntegration(healthy, revision, tree, "SSD disconnected"),
  );
  const state = new IntegrationLedger(directory).state;
  assert.equal(state.current.status, "healthy");
  assert.deepEqual(state.quarantined, []);
  assert.throws(() => assertHealthyMain(state, revision, tree), /unverified/);
  assertMayVerifyMain(state, release, revision);
  assertHealthyMain(
    verifiedIntegration(state, revision, tree, proof),
    revision,
    tree,
  );
  const neverVerified = unavailableIntegration(
    emptyIntegration(),
    revision,
    tree,
    "Docker unavailable",
  );
  assert.throws(
    () => assertMayVerifyMain(neverVerified, release, revision),
    /Quarantined/,
  );
});
