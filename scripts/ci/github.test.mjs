import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createGitHubClient,
  expectedApprovalRunTitle,
  hasOwnerReviewApproval,
  isValidRepository,
  isValidSha,
  latestCheckRunPassed,
  latestStatusForContext,
  matchesApprovalWorkflowRun,
} from "./github.mjs";

const HEAD = "a".repeat(40);
const OTHER_SHA = "b".repeat(40);
const OWNER_ID = 229341262;

test("repository and SHA validation reject malformed inputs", () => {
  assert.equal(isValidRepository("oran-h/branch-and-conquer"), true);
  assert.equal(isValidRepository("oran-h/branch-and-conquer/extra"), false);
  assert.equal(isValidRepository("../evil"), false);
  assert.equal(isValidRepository("oran-h/.."), false);
  assert.equal(isValidRepository("oran-h/."), false);
  assert.equal(isValidSha(HEAD), true);
  assert.equal(isValidSha(HEAD.toUpperCase()), false);
  assert.equal(isValidSha("short"), false);
});

test("owner review approval requires latest non-comment review to be APPROVED on current head", () => {
  assert.equal(
    hasOwnerReviewApproval(
      [
        {
          id: 1,
          user: { id: OWNER_ID },
          state: "APPROVED",
          commit_id: HEAD,
          submitted_at: "2026-12-03T10:00:00Z",
        },
        {
          id: 2,
          user: { id: OWNER_ID },
          state: "COMMENTED",
          commit_id: HEAD,
          submitted_at: "2026-12-03T10:05:00Z",
        },
      ],
      OWNER_ID,
      HEAD,
    ),
    true,
  );

  assert.equal(
    hasOwnerReviewApproval(
      [
        {
          id: 1,
          user: { id: OWNER_ID },
          state: "APPROVED",
          commit_id: HEAD,
          submitted_at: "2026-12-03T10:00:00Z",
        },
        {
          id: 2,
          user: { id: OWNER_ID },
          state: "CHANGES_REQUESTED",
          commit_id: HEAD,
          submitted_at: "2026-12-03T10:10:00Z",
        },
      ],
      OWNER_ID,
      HEAD,
    ),
    false,
  );

  assert.equal(
    hasOwnerReviewApproval(
      [
        {
          id: 1,
          user: { id: OWNER_ID },
          state: "APPROVED",
          commit_id: OTHER_SHA,
          submitted_at: "2026-12-03T10:00:00Z",
        },
      ],
      OWNER_ID,
      HEAD,
    ),
    false,
  );

  assert.equal(
    hasOwnerReviewApproval(
      [
        {
          id: 1,
          user: { id: 999 },
          state: "APPROVED",
          commit_id: HEAD,
          submitted_at: "2026-12-03T10:00:00Z",
        },
      ],
      OWNER_ID,
      HEAD,
    ),
    false,
  );
});

test("approval workflow run requires matching path, event, branch, title, conclusion, and owner environment approval", () => {
  const validRun = {
    path: ".github/workflows/owner-approve.yml",
    event: "workflow_dispatch",
    head_branch: "main",
    status: "completed",
    conclusion: "success",
    display_title: expectedApprovalRunTitle(42, HEAD),
  };
  const validApprovals = [
    {
      state: "approved",
      user: { id: OWNER_ID },
      environments: [{ name: "owner-pr-approval" }],
    },
  ];
  const opts = { ownerId: OWNER_ID, prNumber: 42, headSha: HEAD };

  assert.equal(
    matchesApprovalWorkflowRun(validRun, validApprovals, opts),
    true,
  );
  assert.equal(
    matchesApprovalWorkflowRun(
      { ...validRun, head_branch: "feature" },
      validApprovals,
      opts,
    ),
    false,
  );
  assert.equal(
    matchesApprovalWorkflowRun(
      { ...validRun, conclusion: "failure" },
      validApprovals,
      opts,
    ),
    false,
  );
  assert.equal(
    matchesApprovalWorkflowRun(
      { ...validRun, display_title: expectedApprovalRunTitle(42, OTHER_SHA) },
      validApprovals,
      opts,
    ),
    false,
  );
  assert.equal(
    matchesApprovalWorkflowRun(
      validRun,
      [
        {
          state: "approved",
          user: { id: 123 },
          environments: [{ name: "owner-pr-approval" }],
        },
      ],
      opts,
    ),
    false,
  );
  assert.equal(
    matchesApprovalWorkflowRun(
      validRun,
      [
        {
          state: "approved",
          user: { id: OWNER_ID },
          environments: [{ name: "other" }],
        },
      ],
      opts,
    ),
    false,
  );
});

test("latestStatusForContext and latestCheckRunPassed pick the most recent entry", () => {
  assert.deepEqual(
    latestStatusForContext(
      [
        { context: "guard", state: "success" },
        { context: "guard", state: "pending" },
      ],
      "guard",
    ),
    { context: "guard", state: "success" },
  );
  assert.equal(
    latestCheckRunPassed([
      {
        id: 1,
        name: "check",
        status: "completed",
        conclusion: "failure",
        completed_at: "2026-12-03T10:00:00Z",
      },
      {
        id: 2,
        name: "check",
        status: "completed",
        conclusion: "success",
        completed_at: "2026-12-03T10:05:00Z",
      },
    ]),
    true,
  );
  assert.equal(
    latestCheckRunPassed([
      {
        id: 1,
        name: "check",
        status: "in_progress",
        conclusion: null,
        started_at: "2026-12-03T10:00:00Z",
      },
    ]),
    false,
  );
});

test("client handles missing workflow runs cleanly and flags truncated review threads as ineligible", async () => {
  const client = createGitHubClient({
    token: "test-token",
    fetchImpl: async (url, init) => {
      if (url.includes("/actions/workflows/")) {
        return new Response(JSON.stringify({ message: "Not Found" }), {
          status: 404,
        });
      }
      if (url.endsWith("/graphql")) {
        const body = JSON.parse(init.body);
        const truncated = body.variables.number === 10;
        return new Response(
          JSON.stringify({
            data: {
              repository: {
                pullRequest: {
                  reviewThreads: {
                    pageInfo: { hasNextPage: truncated },
                    nodes: [{ isResolved: true }],
                  },
                },
              },
            },
          }),
          { status: 200 },
        );
      }
      throw new Error(`Unexpected URL: ${url}`);
    },
  });

  assert.equal(
    await client.hasOwnerApprovalRun("oran-h/branch-and-conquer", {
      ownerId: OWNER_ID,
      prNumber: 7,
      headSha: HEAD,
    }),
    false,
  );

  const okThreads = await client.getUnresolvedReviewThreads(
    "oran-h/branch-and-conquer",
    9,
  );
  assert.equal(okThreads.eligible, true);

  const truncatedThreads = await client.getUnresolvedReviewThreads(
    "oran-h/branch-and-conquer",
    10,
  );
  assert.equal(truncatedThreads.eligible, false);
  assert.equal(truncatedThreads.truncated, true);
});

test("resolvePullMergeState polls lazy merge_commit_sha until parents align with live main", async () => {
  const MAIN = "1".repeat(40);
  const OLD_MAIN = "2".repeat(40);
  const OLD_MERGE = "3".repeat(40);
  const NEW_MERGE = "4".repeat(40);
  const TREE = "5".repeat(40);
  let pullCalls = 0;

  const client = createGitHubClient({
    token: "test-token",
    sleep: async () => {},
    fetchImpl: async (url) => {
      if (url.endsWith("/pulls/15")) {
        pullCalls += 1;
        const sha = pullCalls < 3 ? OLD_MERGE : NEW_MERGE;
        return new Response(
          JSON.stringify({
            number: 15,
            mergeable: pullCalls < 2 ? null : true,
            head: { sha: HEAD },
            merge_commit_sha: sha,
          }),
          { status: 200 },
        );
      }
      if (url.endsWith(`/git/commits/${OLD_MERGE}`)) {
        return new Response(
          JSON.stringify({
            sha: OLD_MERGE,
            parents: [{ sha: OLD_MAIN }, { sha: HEAD }],
            tree: { sha: TREE },
          }),
          { status: 200 },
        );
      }
      if (url.endsWith(`/git/commits/${NEW_MERGE}`)) {
        return new Response(
          JSON.stringify({
            sha: NEW_MERGE,
            parents: [{ sha: MAIN }, { sha: HEAD }],
            tree: { sha: TREE },
          }),
          { status: 200 },
        );
      }
      throw new Error(`Unexpected URL: ${url}`);
    },
  });

  const resolved = await client.resolvePullMergeState(
    "oran-h/branch-and-conquer",
    15,
    MAIN,
  );
  assert.equal(pullCalls, 3);
  assert.equal(resolved.mergeCommit.sha, NEW_MERGE);
});

test("mergePull returns HTTP 403 rejection without throwing", async () => {
  const client = createGitHubClient({
    token: "test-token",
    fetchImpl: async () =>
      new Response(
        JSON.stringify({ message: "Resource not accessible by integration" }),
        { status: 403 },
      ),
  });
  const result = await client.mergePull("oran-h/branch-and-conquer", 987, {
    sha: HEAD,
  });
  assert.equal(result.ok, false);
  assert.equal(result.status, 403);
  assert.equal(result.data.message, "Resource not accessible by integration");
});

test("listPullCommits paginates pull request commits", async () => {
  const seenUrls = [];
  const client = createGitHubClient({
    token: "test-token",
    fetchImpl: async (url) => {
      seenUrls.push(String(url));
      return new Response(
        JSON.stringify([{ sha: HEAD, commit: { message: "feat" } }]),
        { status: 200 },
      );
    },
  });
  const commits = await client.listPullCommits(
    "oran-h/branch-and-conquer",
    609,
  );
  assert.equal(commits.length, 1);
  assert.equal(commits[0].sha, HEAD);
  assert.match(
    seenUrls[0],
    /\/repos\/oran-h\/branch-and-conquer\/pulls\/609\/commits/,
  );
});
