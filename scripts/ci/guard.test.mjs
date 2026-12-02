import assert from "node:assert/strict";
import { test } from "node:test";
import { evaluateGuard } from "./guard.mjs";

const file = (filename, patch, status = "modified") => ({
  filename,
  status,
  patch,
});

test("ordinary documentation passes without review", () => {
  const decision = evaluateGuard([
    file("docs/testing.md", "+Document the browser budget."),
  ]);
  assert.equal(decision.state, "success");
});

test("hidden bidirectional text in runtime code fails", () => {
  const decision = evaluateGuard([
    file("apps/web/src/hud.ts", "+const label = 'ok';\u202E"),
  ]);
  assert.equal(decision.state, "failure");
});

test("a code diff GitHub did not provide cannot pass as reviewed", () => {
  const decision = evaluateGuard([
    { filename: "apps/web/src/hud.ts", status: "modified" },
  ]);
  assert.equal(decision.state, "failure");
});

test("executable files fail even when the diff is plain text", () => {
  const decision = evaluateGuard([
    file("tools/install.sh", "+echo hi", "added"),
  ]);
  assert.equal(decision.state, "failure");
});

test("workflow and maintainer control changes need owner control review", () => {
  const workflow = evaluateGuard([
    file(".github/workflows/ci.yml", "+on: push"),
  ]);
  assert.equal(workflow.state, "pending");
  const maintainer = evaluateGuard([
    file("scripts/maintainer/policy.mjs", "+export const x = 1;"),
  ]);
  assert.equal(maintainer.state, "pending");
});

test("a suspicious finding outranks a control change", () => {
  const decision = evaluateGuard([
    file(".github/workflows/ci.yml", "+on: push\u202E"),
  ]);
  assert.equal(decision.state, "failure");
});
