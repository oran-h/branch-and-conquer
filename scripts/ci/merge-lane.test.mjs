import assert from "node:assert/strict";
import { test } from "node:test";
import { computeNextFreezeState } from "./freeze.mjs";
import {
  DEFAULT_REVIEW_BOT_LOGIN,
  MERGE_GATE_CONTEXT,
  RETRY_COOLDOWN_MS,
  assessCandidate,
  baseTag,
  buildSquashCommitMessage,
  evaluateReviewBotGate,
  extractClosingIssueTrailers,
  failureCommentMarker,
  landCandidate,
  planLane,
} from "./merge-lane.mjs";

const MAIN = "1".repeat(40);
const HEAD = "2".repeat(40);
const MERGE = "3".repeat(40);
const TREE = "4".repeat(40);
const LANDED = "5".repeat(40);
const OWNER_ID = 229341262;
const NOW_ISO = "2026-12-03T12:00:00.000Z";
const NOW_MS = Date.parse(NOW_ISO);

const activeFreeze = computeNextFreezeState(null, "unfreeze", {
  updatedBy: "oran-h",
  now: NOW_ISO,
});

function baseFacts(overrides = {}) {
  return {
    pr: {
      number: 101,
      title: "Fix unit pathfinding",
      state: "open",
      draft: false,
      mergeable: true,
      base: { ref: "main", sha: MAIN },
      head: { sha: HEAD },
      merge_commit_sha: MERGE,
      created_at: "2026-12-01T00:00:00Z",
    },
    mainSha: MAIN,
    mergeCommit: {
      sha: MERGE,
      parents: [{ sha: MAIN }, { sha: HEAD }],
      tree: { sha: TREE },
    },
    ownerApproved: true,
    checkPassed: true,
    guardDecision: { state: "success", description: "ok" },
    reviewThreads: { unresolvedCount: 0, truncated: false, eligible: true },
    freezeState: activeFreeze,
    lastGateStatus: null,
    requirements: { fullMatch: false },
    nowMs: NOW_MS,
    ...overrides,
  };
}

test("assessCandidate accepts a fully eligible PR and rejects each failing gate", () => {
  const ok = assessCandidate(baseFacts());
  assert.equal(ok.eligible, true);
  assert.equal(ok.candidate.treeSha, TREE);
  assert.equal("title" in ok.candidate, false);

  assert.equal(
    assessCandidate(baseFacts({ freezeState: null })).reasonCode,
    "frozen",
  );
  assert.equal(
    assessCandidate(baseFacts({ ownerApproved: false })).reasonCode,
    "needs-owner-approval",
  );
  assert.equal(
    assessCandidate(
      baseFacts({
        guardDecision: { state: "pending", description: "control" },
      }),
    ).reasonCode,
    "guard-blocked",
  );
  assert.equal(
    assessCandidate(baseFacts({ checkPassed: false })).reasonCode,
    "check-not-green",
  );
  assert.equal(
    assessCandidate(
      baseFacts({
        reviewThreads: {
          unresolvedCount: 1,
          truncated: false,
          eligible: false,
        },
      }),
    ).reasonCode,
    "unresolved-threads",
  );
  assert.equal(
    assessCandidate(
      baseFacts({
        reviewGate: {
          blocked: true,
          reason: "Automated review requested changes on current head commit",
        },
      }),
    ).reasonCode,
    "review-changes-requested",
  );
  assert.equal(
    assessCandidate(
      baseFacts({
        mergeCommit: {
          sha: MERGE,
          parents: [{ sha: "9".repeat(40) }, { sha: HEAD }],
          tree: { sha: TREE },
        },
      }),
    ).reasonCode,
    "stale-merge-commit",
  );
});

test("assessCandidate skips PR within 6-hour failure cooldown and retries after cooldown", () => {
  const recentFailure = {
    context: MERGE_GATE_CONTEXT,
    state: "failure",
    description: `Merge-lane verification failed ${baseTag(MAIN)}`,
    created_at: new Date(NOW_MS - RETRY_COOLDOWN_MS + 60_000).toISOString(),
  };
  assert.equal(
    assessCandidate(baseFacts({ lastGateStatus: recentFailure })).reasonCode,
    "recent-gate-failure",
  );

  const expiredFailure = {
    ...recentFailure,
    created_at: new Date(NOW_MS - RETRY_COOLDOWN_MS - 1_000).toISOString(),
  };
  assert.equal(
    assessCandidate(baseFacts({ lastGateStatus: expiredFailure })).eligible,
    true,
  );
});

test("planLane posts guard status only when changed, picks oldest eligible PR, and notes remaining approved PRs", async () => {
  const postedStatuses = [];
  const stubClient = {
    async getRef() {
      return { object: { sha: MAIN } };
    },
    async getFileContent() {
      return { sha: "f".repeat(40), content: JSON.stringify(activeFreeze) };
    },
    async listOpenPulls() {
      return [
        {
          number: 20,
          title: "Second PR",
          state: "open",
          draft: false,
          base: { ref: "main" },
          head: { sha: HEAD },
          created_at: "2026-12-02T00:00:00Z",
        },
        {
          number: 10,
          title: "First PR",
          state: "open",
          draft: false,
          base: { ref: "main" },
          head: { sha: HEAD },
          created_at: "2026-12-01T00:00:00Z",
        },
      ];
    },
    async listPullReviews() {
      return [
        {
          id: 1,
          user: { id: OWNER_ID },
          state: "APPROVED",
          commit_id: HEAD,
          submitted_at: NOW_ISO,
        },
      ];
    },
    async hasOwnerApprovalRun() {
      return false;
    },
    async resolvePullMergeState(_repo, prNumber) {
      return {
        pr: {
          number: prNumber,
          title: prNumber === 10 ? "First PR" : "Second PR",
          state: "open",
          draft: false,
          mergeable: true,
          base: { ref: "main", sha: MAIN },
          head: { sha: HEAD },
          merge_commit_sha: MERGE,
        },
        mergeCommit: {
          sha: MERGE,
          parents: [{ sha: MAIN }, { sha: HEAD }],
          tree: { sha: TREE },
        },
      };
    },
    async listPullFiles() {
      return [
        {
          filename: ".github/workflows/ci.yml",
          status: "modified",
          patch: "+name: CI",
        },
      ];
    },
    async listCheckRuns() {
      return [
        {
          id: 1,
          name: "check",
          status: "completed",
          conclusion: "success",
          completed_at: NOW_ISO,
        },
      ];
    },
    async listCommitStatuses() {
      return [{ context: "guard", state: "pending", description: "old" }];
    },
    async createCommitStatus(_repo, sha, payload) {
      postedStatuses.push({ sha, ...payload });
      return payload;
    },
    async getUnresolvedReviewThreads() {
      return { unresolvedCount: 0, truncated: false, eligible: true };
    },
  };

  const plan = await planLane(stubClient, {
    repository: "oran-h/branch-and-conquer",
    ownerId: OWNER_ID,
    dryRun: false,
    nowMs: NOW_MS,
  });
  assert.equal(plan.candidate.prNumber, 10);
  assert.equal(plan.hasMoreApproved, true);
  assert.equal(postedStatuses.length, 1);
  assert.equal(postedStatuses[0].context, "guard");
  assert.equal(postedStatuses[0].state, "success");
});

test("landCandidate records failure with deduplicated comment on failed verify", async () => {
  const statuses = [];
  const comments = [];
  const marker = failureCommentMarker({
    prNumber: 10,
    headSha: HEAD,
    baseSha: MAIN,
    reasonCode: "verify-failed",
  });
  const stubClient = {
    async createCommitStatus(_repo, _sha, payload) {
      statuses.push(payload);
    },
    async listIssueComments() {
      return comments;
    },
    async createIssueComment(_repo, _num, body) {
      comments.push({ body });
    },
  };

  const candidate = {
    prNumber: 10,
    headSha: HEAD,
    baseSha: MAIN,
    mergeSha: MERGE,
    treeSha: TREE,
  };
  const first = await landCandidate(stubClient, {
    repository: "oran-h/branch-and-conquer",
    candidate,
    verifyOutcome: "failure",
    runUrl: "https://github.com/oran-h/branch-and-conquer/actions/runs/1",
  });
  assert.equal(first.action, "verify-failed");
  assert.equal(statuses.length, 1);
  assert.equal(comments.length, 1);
  assert.ok(comments[0].body.includes(marker));

  await landCandidate(stubClient, {
    repository: "oran-h/branch-and-conquer",
    candidate,
    verifyOutcome: "failure",
  });
  assert.equal(comments.length, 1);
});

/** Shared stub GitHub client for `landCandidate` merge tests. */
function createLandStubClient({
  prObj,
  mergeResult = { ok: true, status: 200, data: { sha: LANDED } },
} = {}) {
  const statuses = [];
  const comments = [];
  let dispatched = 0;
  let mergedOptions = null;

  const client = {
    async getRef() {
      return { object: { sha: MAIN } };
    },
    async getFileContent() {
      return { sha: "f".repeat(40), content: JSON.stringify(activeFreeze) };
    },
    async getPull() {
      return prObj;
    },
    async resolvePullMergeState() {
      return {
        pr: prObj,
        mergeCommit: {
          sha: MERGE,
          parents: [{ sha: MAIN }, { sha: HEAD }],
          tree: { sha: TREE },
        },
      };
    },
    async listPullReviews() {
      return [
        {
          id: 1,
          user: { id: OWNER_ID },
          state: "APPROVED",
          commit_id: HEAD,
          submitted_at: NOW_ISO,
        },
      ];
    },
    async hasOwnerApprovalRun() {
      return false;
    },
    async listPullFiles() {
      return [
        { filename: "docs/testing.md", status: "modified", patch: "+ok" },
      ];
    },
    async listCheckRuns() {
      return [
        {
          id: 1,
          name: "check",
          status: "completed",
          conclusion: "success",
          completed_at: NOW_ISO,
        },
      ];
    },
    async listCommitStatuses() {
      return [
        {
          context: "guard",
          state: "success",
          description: "No suspicious findings or control changes",
        },
      ];
    },
    async createCommitStatus(_repo, _sha, payload) {
      statuses.push(payload);
    },
    async getUnresolvedReviewThreads() {
      return { unresolvedCount: 0, truncated: false, eligible: true };
    },
    async listIssueComments() {
      return comments.map((body, idx) => ({ id: idx + 1, body }));
    },
    async createIssueComment(_repo, _num, body) {
      comments.push(body);
    },
    async getCommit(_repo, sha) {
      if (sha === LANDED) {
        return {
          sha: LANDED,
          parents: [{ sha: MAIN }],
          tree: { sha: TREE },
        };
      }
      return null;
    },
    async mergePull(_repo, _num, options) {
      mergedOptions = options;
      return mergeResult;
    },
    async dispatchWorkflow() {
      dispatched += 1;
    },
  };

  return {
    client,
    statuses,
    comments,
    getDispatched: () => dispatched,
    getMergedOptions: () => mergedOptions,
  };
}

test("landCandidate merges, verifies post-merge commit parent and tree, and dispatches follow-up when more PRs wait", async () => {
  const prObj = {
    number: 10,
    title: "Add turret upgrade",
    state: "open",
    draft: false,
    mergeable: true,
    base: { ref: "main", sha: MAIN },
    head: { sha: HEAD },
    merge_commit_sha: MERGE,
  };

  const { client, statuses, getDispatched, getMergedOptions } =
    createLandStubClient({ prObj });

  const result = await landCandidate(client, {
    repository: "oran-h/branch-and-conquer",
    ownerId: OWNER_ID,
    hasMoreApproved: true,
    candidate: {
      prNumber: 10,
      headSha: HEAD,
      baseSha: MAIN,
      mergeSha: MERGE,
      treeSha: TREE,
    },
    verifyOutcome: "success",
    nowMs: NOW_MS,
  });

  assert.deepEqual(result, {
    action: "merged",
    prNumber: 10,
    sha: LANDED,
    dispatchedNext: true,
  });
  assert.equal(getDispatched(), 1);
  assert.equal(getMergedOptions().commitTitle, "Add turret upgrade (#10)");
  assert.equal(statuses.length, 1);
  assert.equal(statuses[0].context, MERGE_GATE_CONTEXT);
  assert.equal(statuses[0].state, "success");
});

test("evaluateReviewBotGate blocks on trusted bot changes_requested, ignores untrusted spoofs, and allows post-review owner override", () => {
  const reviewTime = "2026-12-03T12:05:00.000Z";
  const earlierApprovalMs = Date.parse("2026-12-03T12:00:00.000Z");
  const laterApprovalMs = Date.parse("2026-12-03T12:10:00.000Z");
  const botMarker = `<!-- bac-review:v1:kind=pr:pr=101:sha=${HEAD}:verdict=changes_requested -->\nBlocking defect found.`;

  const spoofOnly = evaluateReviewBotGate({
    prNumber: 101,
    headSha: HEAD,
    comments: [
      {
        id: 1,
        user: { id: 999999, login: "random-dev", type: "User" },
        body: botMarker,
        created_at: reviewTime,
      },
    ],
    ownerApprovedAtMs: earlierApprovalMs,
    ownerId: OWNER_ID,
  });
  assert.equal(spoofOnly.blocked, false);

  const blockedByBot = evaluateReviewBotGate({
    prNumber: 101,
    headSha: HEAD,
    reviews: [
      {
        id: 2,
        user: { id: 777, login: DEFAULT_REVIEW_BOT_LOGIN, type: "Bot" },
        state: "CHANGES_REQUESTED",
        commit_id: HEAD,
        body: botMarker,
        submitted_at: reviewTime,
      },
    ],
    comments: [
      {
        id: 3,
        user: { id: 999999, login: "random-dev", type: "User" },
        body: `<!-- bac-review:v1:kind=pr:pr=101:sha=${HEAD}:verdict=clean -->`,
        created_at: "2026-12-03T12:06:00.000Z",
      },
    ],
    ownerApprovedAtMs: earlierApprovalMs,
    ownerId: OWNER_ID,
  });
  assert.equal(blockedByBot.blocked, true);
  assert.equal(blockedByBot.overriddenByOwner, false);

  const overriddenByOwner = evaluateReviewBotGate({
    prNumber: 101,
    headSha: HEAD,
    reviews: [
      {
        id: 2,
        user: { id: 777, login: DEFAULT_REVIEW_BOT_LOGIN, type: "Bot" },
        state: "CHANGES_REQUESTED",
        commit_id: HEAD,
        body: botMarker,
        submitted_at: reviewTime,
      },
    ],
    ownerApprovedAtMs: laterApprovalMs,
    ownerId: OWNER_ID,
  });
  assert.equal(overriddenByOwner.blocked, false);
  assert.equal(overriddenByOwner.overriddenByOwner, true);
});

test("landCandidate rejects malformed candidate identifiers", async () => {
  await assert.rejects(
    () =>
      landCandidate(
        {},
        {
          repository: "oran-h/branch-and-conquer",
          candidate: {
            prNumber: 10,
            headSha: "not-a-sha",
            baseSha: MAIN,
            mergeSha: MERGE,
            treeSha: TREE,
          },
          verifyOutcome: "success",
        },
      ),
    /Invalid candidate headSha/,
  );
});

test("landCandidate handles HTTP 403 merge rejection on fork PRs without throwing", async () => {
  const { client, statuses, comments, getDispatched } = createLandStubClient({
    prObj: {
      number: 987,
      title: "Refuse contained status",
      state: "open",
      draft: false,
      mergeable: true,
      base: { ref: "main", sha: MAIN },
      head: {
        sha: HEAD,
        repo: { fork: true, full_name: "contributor/branch-and-conquer" },
      },
      merge_commit_sha: MERGE,
    },
    mergeResult: {
      ok: false,
      status: 403,
      data: { message: "Resource not accessible by integration" },
    },
  });

  const result = await landCandidate(client, {
    repository: "oran-h/branch-and-conquer",
    ownerId: OWNER_ID,
    hasMoreApproved: true,
    candidate: {
      prNumber: 987,
      headSha: HEAD,
      baseSha: MAIN,
      mergeSha: MERGE,
      treeSha: TREE,
    },
    verifyOutcome: "success",
    nowMs: NOW_MS,
  });

  assert.deepEqual(result, { action: "merge-rejected", status: 403 });
  assert.equal(getDispatched(), 1);
  assert.equal(statuses.at(-1).context, MERGE_GATE_CONTEXT);
  assert.equal(statuses.at(-1).state, "failure");
  assert.match(statuses.at(-1).description, /^Merge rejected \(403\)/);
  assert.equal(comments.length, 1);
  assert.match(comments[0], /Cross-repo fork PRs/);
});

test("extractClosingIssueTrailers extracts deduplicated closing references outside code blocks", () => {
  const body = [
    "Closes #811",
    "fixes #870, #871 and Resolves oran-h/other#42.",
    "Repeat: closes #811.",
    "Inline example: `Fixes #999` should be ignored.",
    "<!-- Closes #998 -->",
    "```md",
    "Closes #997",
    "```",
  ].join("\n");

  assert.deepEqual(extractClosingIssueTrailers(body), [
    "Closes #811",
    "Fixes #870",
    "Fixes #871",
    "Resolves oran-h/other#42",
  ]);
  assert.deepEqual(extractClosingIssueTrailers(""), []);
});

test("buildSquashCommitMessage preserves commit bodies, Co-authored-by trailers, and appends missing closing trailers", () => {
  const msg = buildSquashCommitMessage({
    prTitle: "Add P shortcut (#603)",
    prBody: "Closes #603\nResolves #604\n",
    commitTitle: "Add P shortcut (#603) (#609)",
    commits: [
      {
        parents: [{ sha: MAIN }],
        commit: {
          message:
            "Add P as the keyboard shortcut for Patrol (#603)\n\nInitial implementation.\n\nCo-authored-by: Helper <helper@example.com>",
          author: { name: "Nathan", email: "nathan@example.com" },
        },
      },
      {
        parents: [{ sha: MAIN }, { sha: HEAD }],
        commit: {
          message: "Merge main into feat/603-patrol-shortcut",
          author: { name: "Oran", email: "oran@example.com" },
        },
      },
      {
        parents: [{ sha: HEAD }],
        commit: {
          message: "Adapt Patrol UI (#603)",
          author: { name: "Oran", email: "oran@example.com" },
        },
      },
    ],
  });

  assert.equal(
    msg,
    [
      "* Add P as the keyboard shortcut for Patrol (#603)\n\nInitial implementation.\n\n* Adapt Patrol UI (#603)",
      "Closes #603\nResolves #604",
      "Co-authored-by: Oran <oran@example.com>\nCo-authored-by: Helper <helper@example.com>",
    ].join("\n\n"),
  );

  // When commits already carry every closing reference, return undefined.
  assert.equal(
    buildSquashCommitMessage({
      prTitle: "Fix thing",
      prBody: "Closes #10",
      commits: [
        {
          parents: [{ sha: MAIN }],
          commit: {
            message: "Fix thing\n\nCloses #10",
            author: { name: "Nathan", email: "nathan@example.com" },
          },
        },
      ],
    }),
    undefined,
  );
});

test("landCandidate passes commitMessage with closing trailers from PR body", async () => {
  const prObj = {
    number: 871,
    title: "Name the next Survival wave approach",
    body: "Closes #811\nCloses #870\n\nDetails.",
    state: "open",
    draft: false,
    mergeable: true,
    base: { ref: "main", sha: MAIN },
    head: { sha: HEAD },
    merge_commit_sha: MERGE,
  };

  const { client, getMergedOptions } = createLandStubClient({ prObj });
  client.listPullCommits = async () => [
    {
      parents: [{ sha: MAIN }],
      commit: {
        message: "Add survival cue",
        author: { name: "Ben", email: "ben@example.com" },
      },
    },
  ];

  const result = await landCandidate(client, {
    repository: "oran-h/branch-and-conquer",
    ownerId: OWNER_ID,
    hasMoreApproved: false,
    candidate: {
      prNumber: 871,
      headSha: HEAD,
      baseSha: MAIN,
      mergeSha: MERGE,
      treeSha: TREE,
    },
    verifyOutcome: "success",
    nowMs: NOW_MS,
  });

  assert.equal(result.action, "merged");
  assert.equal(
    getMergedOptions().commitTitle,
    "Name the next Survival wave approach (#871)",
  );
  assert.equal(
    getMergedOptions().commitMessage,
    "* Add survival cue\n\nCloses #811\nCloses #870",
  );
});
