import { test } from "node:test";
import assert from "node:assert/strict";
import { planQueue } from "./queue-plan.mjs";

const now = "2026-11-18T19:00:00Z";
const pr = (number, extra = {}) => ({
  number,
  author: "contributor",
  head: "a".repeat(40),
  base: "b".repeat(40),
  draft: false,
  createdAt: `2026-11-${String(number).padStart(2, "0")}T12:00:00Z`,
  updatedAt: now,
  ...extra,
});
const handoff = {
  head: "a".repeat(40),
  updatedAt: now,
  kind: "peer",
  actor: "peer-reviewer",
  action: "Re-review the repaired PR",
  url: "https://github.com/oran-h/branch-and-conquer/pull/1#review",
};

test("old quiet ready PRs remain ahead of newer work and drafts", () => {
  const initial = planQueue(
    [pr(3), pr(1), pr(2, { draft: true })],
    {},
    {},
    now,
  );
  const next = planQueue(
    [pr(3), pr(1), pr(2, { draft: true })],
    initial,
    {},
    "2026-11-18T20:00:00Z",
  );
  assert.deepEqual(next.suggested, [1, 3]);
  assert.equal(next.summary.changed, 0);
  assert.equal(next.summary.drafts, 1);
});

test("current explicit handoffs park external waits without hiding them", () => {
  const result = planQueue([pr(1), pr(2)], {}, { 1: handoff }, now);
  assert.deepEqual(result.suggested, [2]);
  assert.equal(result.summary.contributor, 1);
  assert.equal(result.entries[1].waitingOn.actor, "peer-reviewer");
  assert.equal(result.queue.length, 2);
  assert.equal(result.advisoryOnly, true);
});

test("a changed head or discussion invalidates a parked handoff", () => {
  for (const change of [
    { head: "c".repeat(40) },
    { updatedAt: "2026-11-18T19:01:00Z" },
  ]) {
    const result = planQueue([pr(1, change)], {}, { 1: handoff }, now);
    assert.deepEqual(result.suggested, [1]);
    assert.equal(result.entries[1].waitingOn.actor, "oran-h");
  }
});

test("branch refresh preserves queue age; base change is not a head change", () => {
  const previous = planQueue([pr(1)], {}, {}, now);
  const head = planQueue([pr(1, { head: "c".repeat(40) })], previous, {}, now);
  assert.equal(head.entries[1].readySince, previous.entries[1].readySince);
  const base = planQueue([pr(1, { base: "d".repeat(40) })], previous, {}, now);
  assert.equal(base.entries[1].changed, true);
  assert.equal(base.entries[1].headChanged, false);
});

test("draft-to-ready transition starts waiting age and closed PRs disappear", () => {
  const previous = planQueue([pr(1, { draft: true }), pr(2)], {}, {}, now);
  const next = planQueue([pr(1)], previous, {}, now);
  assert.equal(next.entries[1].readySince, now);
  assert.equal(next.entries[2], undefined);
});

test("incomplete or foreign handoffs cannot silently park review work", () => {
  for (const change of [
    { url: "https://example.com/permission" },
    { actor: "" },
    { action: "" },
    { kind: "approved" },
  ]) {
    const result = planQueue(
      [pr(1)],
      {},
      { 1: { ...handoff, ...change } },
      now,
    );
    assert.deepEqual(result.suggested, [1]);
  }
});

test("a six-item shortlist never truncates the full queue or mutates prior state", () => {
  const previous = planQueue([pr(1)], {}, {}, now);
  const before = JSON.stringify(previous);
  const result = planQueue(
    Array.from({ length: 9 }, (_, i) => pr(i + 1)),
    previous,
    {},
    now,
  );
  assert.equal(result.suggested.length, 6);
  assert.equal(result.queue.length, 9);
  assert.equal(JSON.stringify(previous), before);
});

test("newly ready older PRs retain creation priority", () => {
  const initial = planQueue([pr(1, { draft: true }), pr(2)], {}, {}, now);
  const readyAt = "2026-11-18T20:00:00Z";
  const ready = planQueue([pr(2), pr(1)], initial, {}, readyAt);
  assert.deepEqual(ready.suggested, [1, 2]);
  assert.equal(ready.entries[1].readySince, readyAt);
  assert.equal(ready.entries[1].firstSeenAt, now);
});
