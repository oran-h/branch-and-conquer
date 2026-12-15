import assert from "node:assert/strict";
import { test } from "node:test";
import { runCheckStages } from "./check-stages.mjs";

test("all five existing checks retain order and report elapsed wall time", () => {
  const calls = [],
    records = [];
  let clock = 0;
  const code = runCheckStages({
    execute: (stage) => {
      calls.push(stage);
      return { status: 0 };
    },
    now: () => (clock += 125),
    report: (record) => records.push(record),
  });
  assert.equal(code, 0);
  assert.deepEqual(calls, [
    "typecheck",
    "lint",
    "format:check",
    "test",
    "build",
  ]);
  assert.equal(records.length, 5);
  assert.ok(
    records.every(
      (record) => record.seconds === 0.125 && record.exitCode === 0,
    ),
  );
});

test("a failed stage propagates its status and prevents every later check", () => {
  const calls = [],
    records = [];
  const code = runCheckStages({
    execute: (stage) => {
      calls.push(stage);
      return { status: stage === "lint" ? 7 : 0 };
    },
    report: (record) => records.push(record),
  });
  assert.equal(code, 7);
  assert.deepEqual(calls, ["typecheck", "lint"]);
  assert.equal(records.at(-1).exitCode, 7);
});

test("launch errors, thrown errors and terminated children cannot produce green checks", () => {
  for (const execute of [
    () => ({ status: null, error: { code: "ENOENT" } }),
    () => {
      throw new Error("launch failed");
    },
    () => ({ status: null, signal: "SIGTERM" }),
    () => ({ status: null }),
  ]) {
    const records = [];
    assert.notEqual(
      runCheckStages({ execute, report: (record) => records.push(record) }),
      0,
    );
    assert.equal(records.length, 1);
    assert.notEqual(records[0].exitCode, 0);
  }
});
