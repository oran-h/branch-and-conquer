import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  ReleaseLedger,
  emptyRelease,
  completeRelease,
  freezeRelease,
  assertMayMerge,
  assertMayPublish,
} from "./release-state.mjs";
import { publishRelease, rollbackRelease } from "./release.mjs";

const old = "a".repeat(40),
  next = "b".repeat(40),
  fixed = "c".repeat(40);
const versionId = "12345678-1234-1234-1234-123456789abc";
function fixture(t) {
  const directory = mkdtempSync(join(tmpdir(), "bac-release-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const ledger = new ReleaseLedger(directory);
  ledger.save(
    "baseline",
    completeRelease(emptyRelease(), { revision: old, versionId }),
  );
  const calls = [];
  let head = next,
    live = old;
  const archived = new Set([old]);
  const io = {
    ledger,
    main: async () => head,
    live: async () => ({ revision: live }),
    archived: async (sha) => archived.has(sha),
    preflight: async () => versionId,
    verify: async (sha) => {
      calls.push("verify");
      return { main: sha, buildDigest: "d".repeat(64) };
    },
    deploy: async () => {
      calls.push("deploy");
      live = head;
    },
    version: async () => versionId,
    verifyLive: async (sha) => {
      calls.push("verify-live");
      assert.equal(live, sha);
    },
    capture: async () => {
      calls.push("capture");
    },
    archive: async () => {
      calls.push("archive");
      archived.add(live);
    },
    rollback: async (target) => {
      calls.push("rollback");
      live = target.revision;
    },
  };
  return {
    io,
    calls,
    ledger,
    directory,
    head: (value) => (head = value),
    live: () => live,
    setLive: (value) => (live = value),
  };
}
test("a completed release is idempotent and a pending gallery holds the next release, independently of integration", async (t) => {
  const f = fixture(t);
  assert.equal((await publishRelease(f.io)).status, "published");
  assert.deepEqual(f.calls, [
    "verify",
    "deploy",
    "verify-live",
    "capture",
    "archive",
  ]);
  f.calls.length = 0;
  assert.equal((await publishRelease(f.io)).status, "current");
  assert.deepEqual(f.calls, []);
  assertMayMerge(f.ledger.state);
  const pending = {
    ...f.ledger.state,
    attempt: { revision: next, phase: "capturing-failed" },
  };
  assertMayMerge(pending);
  assert.throws(() => assertMayPublish(pending, fixed), /pending release/);
  assertMayMerge(pending, true);
});
test("failed live verification restores the prior version and persists quarantine across the next cycle", async (t) => {
  const f = fixture(t);
  f.io.verifyLive = async () => {
    throw new Error("Broken production controls");
  };
  await assert.rejects(publishRelease(f.io), /Broken production/);
  assert.equal(f.live(), old);
  assert.ok(f.calls.includes("rollback"));
  const reloaded = new ReleaseLedger(f.directory);
  assert.equal(reloaded.state.mode, "frozen");
  assert.throws(
    () => assertMayPublish(reloaded.state, next, true),
    /Quarantined/,
  );
  f.calls.length = 0;
  assert.equal(
    (await publishRelease({ ...f.io, ledger: reloaded })).status,
    "frozen",
  );
  assert.deepEqual(f.calls, []);
  assertMayMerge(reloaded.state);
});
test("capture failure is repaired without redeploying; source and actual production remain the same", async (t) => {
  const f = fixture(t),
    capture = f.io.capture;
  f.io.capture = async () => {
    throw new Error("Selector needs repair");
  };
  await assert.rejects(publishRelease(f.io), /Selector/);
  assert.equal(f.live(), next);
  assertMayMerge(f.ledger.state);
  f.calls.length = 0;
  f.io.capture = capture;
  await publishRelease(f.io);
  assert.deepEqual(f.calls, ["verify", "verify-live", "capture", "archive"]);
  assert.equal(f.ledger.state.attempt.phase, "complete");
});
test("a pinned pending gallery survives restart and main advancing, without deployment or capture of the newer main", async (t) => {
  const f = fixture(t),
    capture = f.io.capture;
  f.io.capture = async () => {
    throw new Error("Capture unavailable");
  };
  await assert.rejects(publishRelease(f.io), /Capture unavailable/);
  const quarantineBefore = [...f.ledger.state.quarantined];
  f.head(fixed);
  f.calls.length = 0;
  f.io.capture = async (sha, result) => {
    assert.equal(sha, next);
    assert.equal(result.main, next);
    await capture();
  };
  const reloaded = new ReleaseLedger(f.directory);
  const released = await publishRelease({ ...f.io, ledger: reloaded });
  assert.equal(released.revision, next);
  assert.equal(f.live(), next);
  assert.deepEqual(f.calls, ["verify", "verify-live", "capture", "archive"]);
  assert.equal(reloaded.state.lastGood.revision, next);
  assert.deepEqual(reloaded.state.quarantined, quarantineBefore);
  f.calls.length = 0;
  f.io.capture = capture;
  assert.equal(
    (await publishRelease({ ...f.io, ledger: reloaded })).revision,
    fixed,
  );
  assert.ok(f.calls.includes("deploy"));
});
test("external rollback is preserved and a new fully verified repair can resume publishing", async (t) => {
  const f = fixture(t);
  await publishRelease(f.io);
  f.setLive(old);
  f.calls.length = 0;
  assert.equal((await publishRelease(f.io)).status, "frozen");
  assert.deepEqual(f.calls, []);
  assert.equal(f.live(), old);
  f.head(fixed);
  assert.equal(
    (await publishRelease(f.io, { recovery: true })).status,
    "published",
  );
  assert.equal(f.ledger.state.mode, "active");
  assert.equal(f.ledger.state.previousGood.revision, old);
  assert.ok(f.ledger.state.quarantined.includes(next));
});
test("rollback freezes before mutation, and a failed rollback stays frozen", async (t) => {
  const f = fixture(t);
  await publishRelease(f.io);
  f.io.rollback = async () => {
    assert.equal(f.ledger.state.mode, "frozen");
    throw new Error("Provider temporarily unavailable");
  };
  await assert.rejects(
    rollbackRelease(f.io, { reason: "Restore the previous release" }),
    /Provider/,
  );
  assert.equal(new ReleaseLedger(f.directory).state.mode, "frozen");
  assert.throws(
    () => assertMayPublish(f.ledger.state, next, true),
    /Quarantined/,
  );
});
test("missing production metadata and a superseded main never trigger deployment or quarantine a good revision", async (t) => {
  const f = fixture(t);
  f.io.live = async () => null;
  await assert.rejects(publishRelease(f.io), /unavailable/);
  assert.deepEqual(f.calls, []);
  f.io.live = async () => ({ revision: old });
  f.io.verify = async () => {
    f.head(fixed);
    return {};
  };
  assert.equal((await publishRelease(f.io)).status, "superseded");
  assert.equal(f.ledger.state.mode, "active");
  assert.deepEqual(f.ledger.state.quarantined, []);
});
test("manual freezes survive restart and cannot be bypassed by ordinary publication", async (t) => {
  const f = fixture(t);
  f.ledger.save(
    "freeze",
    freezeRelease(f.ledger.state, next, "Pause for incident diagnosis"),
  );
  const ledger = new ReleaseLedger(f.directory);
  assert.equal((await publishRelease({ ...f.io, ledger })).status, "frozen");
  assert.deepEqual(f.calls, []);
  assert.throws(() => assertMayMerge(ledger.state, true), /operator hold/);
  assert.throws(
    () => assertMayPublish(ledger.state, next, true),
    /operator hold/,
  );
});
test("unavailable local verification defers publication without quarantining source or clearing an existing freeze", async (t) => {
  const f = fixture(t);
  f.io.verify = async () => {
    throw Object.assign(new Error("SSD disconnected"), {
      integrationUnavailable: true,
    });
  };
  await assert.rejects(publishRelease(f.io), /SSD/);
  assert.equal(f.ledger.state.mode, "active");
  assert.deepEqual(f.ledger.state.quarantined, []);
  assert.equal(f.ledger.state.attempt.phase, "verifying-failed");
  f.ledger.save(
    "incident",
    freezeRelease(f.ledger.state, next, "Existing source failure", true),
  );
  f.head(fixed);
  await assert.rejects(publishRelease(f.io, { recovery: true }), /SSD/);
  assert.equal(f.ledger.state.mode, "frozen");
  assert.deepEqual(f.ledger.state.quarantined, [next]);
  assert.equal(f.live(), old);
});

test("control-plane unavailability before deployment preserves active and recovery ledgers", async (t) => {
  for (const recovery of [false, true]) {
    const f = fixture(t);
    if (recovery) {
      f.ledger.save(
        "incident",
        freezeRelease(f.ledger.state, next, "Provider outage", true),
      );
      f.head(fixed);
    }
    const before = structuredClone(f.ledger.state);
    f.io.preflight = async () => {
      f.calls.push("preflight");
      throw new Error("Cloudflare control plane: 503 no healthy upstream");
    };
    await assert.rejects(
      publishRelease(f.io, { recovery }),
      /503 no healthy upstream/,
    );
    assert.deepEqual(f.calls, ["preflight"]);
    assert.deepEqual(f.ledger.state, before);
    assert.equal(f.live(), old);
    assert.deepEqual(new ReleaseLedger(f.directory).state, before);
  }
});

test("deployment readiness is checked before verification and upload", async (t) => {
  const f = fixture(t);
  f.io.preflight = async () => {
    f.calls.push("preflight");
    return versionId;
  };
  assert.equal((await publishRelease(f.io)).status, "published");
  assert.deepEqual(f.calls, [
    "preflight",
    "verify",
    "deploy",
    "verify-live",
    "capture",
    "archive",
  ]);
});

test("a live pending gallery skips the deployment readiness preflight", async (t) => {
  const f = fixture(t),
    capture = f.io.capture;
  f.io.capture = async () => {
    throw new Error("Capture interrupted");
  };
  await assert.rejects(publishRelease(f.io), /Capture interrupted/);
  f.calls.length = 0;
  f.io.capture = capture;
  f.io.preflight = async () => {
    throw new Error("Control plane unavailable");
  };
  assert.equal((await publishRelease(f.io)).status, "published");
  assert.deepEqual(f.calls, ["verify", "verify-live", "capture", "archive"]);
});
