import assert from "node:assert/strict";
import { test } from "node:test";
import {
  evaluateGuard,
  findOpenPullsAtHead,
  guardStatusNeedsUpdate,
} from "./guard.mjs";

const file = (filename, patch, status = "modified") => ({
  filename,
  status,
  patch,
});

test("zero changed files fails closed", () => {
  assert.equal(evaluateGuard([]).state, "failure");
  assert.equal(evaluateGuard(null).state, "failure");
});

test("ordinary documentation passes without review", () => {
  const decision = evaluateGuard([
    file("docs/testing.md", "+Document the browser budget."),
  ]);
  assert.equal(decision.state, "success");
});

test("hidden bidirectional text in runtime code fails even with owner approval", () => {
  const unapproved = evaluateGuard([
    file("apps/web/src/hud.ts", "+const label = 'ok';\u202E"),
  ]);
  assert.equal(unapproved.state, "failure");
  const approved = evaluateGuard(
    [file("apps/web/src/hud.ts", "+const label = 'ok';\u202E")],
    { ownerApproved: true },
  );
  assert.equal(approved.state, "failure");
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

test("workflow, maintainer, and ci control changes need owner control review and close when owner approved", () => {
  for (const path of [
    ".github/workflows/ci.yml",
    "scripts/maintainer/policy.mjs",
    "scripts/ci/merge-lane.mjs",
  ]) {
    const pending = evaluateGuard([file(path, "+export const x = 1;")]);
    assert.equal(pending.state, "pending", path);
    const closed = evaluateGuard([file(path, "+export const x = 1;")], {
      ownerApproved: true,
    });
    assert.equal(closed.state, "success", path);
  }
});

test("a suspicious finding outranks a control change", () => {
  const decision = evaluateGuard(
    [file(".github/workflows/ci.yml", "+on: push\u202E")],
    { ownerApproved: true },
  );
  assert.equal(decision.state, "failure");
});

test("guardStatusNeedsUpdate suppresses duplicate status posts", () => {
  const decision = {
    state: "success",
    description: "No suspicious findings or control changes",
  };
  assert.equal(guardStatusNeedsUpdate([], decision), true);
  assert.equal(
    guardStatusNeedsUpdate([{ context: "guard", ...decision }], decision),
    false,
  );
  assert.equal(
    guardStatusNeedsUpdate(
      [{ context: "guard", state: "pending", description: "old" }],
      decision,
    ),
    true,
  );
});

test("findOpenPullsAtHead uses direct commit pulls first and falls back to open PRs for forks", async () => {
  const HEAD = "a".repeat(40);
  const OTHER = "b".repeat(40);
  let listedOpen = false;
  const directClient = {
    async request(path) {
      assert.equal(
        path,
        `/repos/oran-h/branch-and-conquer/commits/${HEAD}/pulls`,
      );
      return {
        data: [
          { number: 1, state: "closed", head: { sha: HEAD } },
          { number: 2, state: "open", head: { sha: HEAD } },
        ],
      };
    },
    async listOpenPulls() {
      listedOpen = true;
      return [];
    },
  };
  const directMatches = await findOpenPullsAtHead(
    directClient,
    "oran-h/branch-and-conquer",
    HEAD,
  );
  assert.deepEqual(
    directMatches.map((p) => p.number),
    [2],
  );
  assert.equal(listedOpen, false);

  const forkClient = {
    async request() {
      return { data: [] };
    },
    async listOpenPulls() {
      return [
        { number: 986, state: "open", head: { sha: OTHER } },
        { number: 987, state: "open", head: { sha: HEAD } },
      ];
    },
  };
  const forkMatches = await findOpenPullsAtHead(
    forkClient,
    "oran-h/branch-and-conquer",
    HEAD,
  );
  assert.deepEqual(
    forkMatches.map((p) => p.number),
    [987],
  );
});
