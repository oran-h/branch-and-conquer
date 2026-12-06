import { pathToFileURL } from "node:url";
import {
  MAINTAINER_ID,
  needsControlReview,
  requirementsFor,
} from "../maintainer/policy.mjs";
import {
  assertPrNumber,
  assertRepository,
  assertSha,
  createGitHubClient,
  latestOwnerReviewApprovalAt,
  latestStatusForContext,
} from "./github.mjs";

export const CONTEXT = "guard";

// Pure decision shared by pr-guard, owner-approve, merge-lane, and negative tests.
// Runs only from trusted code on the default branch; PR content is data, never code.
export function evaluateGuard(files, { ownerApproved = false } = {}) {
  if (!Array.isArray(files) || files.length === 0) {
    return {
      state: "failure",
      description: "No changed files reported; cannot verify pull request",
    };
  }
  const requirements = requirementsFor(files);
  if (requirements.suspicious.length > 0) {
    return {
      state: "failure",
      description: `${requirements.suspicious.length} suspicious finding(s); owner review required`,
    };
  }
  if (needsControlReview(requirements)) {
    if (ownerApproved) {
      return {
        state: "success",
        description: "Control files changed; owner approval verified for head",
      };
    }
    return {
      state: "pending",
      description: "Control files changed; owner control review required",
    };
  }
  return {
    state: "success",
    description: "No suspicious findings or control changes",
  };
}

export function guardStatusNeedsUpdate(statuses, decision) {
  const latest = latestStatusForContext(statuses, CONTEXT);
  if (!latest) return true;
  return (
    latest.state !== decision.state ||
    latest.description !== decision.description
  );
}

export async function checkOwnerApprovalInfo(
  client,
  repository,
  { ownerId = MAINTAINER_ID, prNumber, headSha, reviews = null },
) {
  const pullReviews =
    reviews ?? (await client.listPullReviews(repository, prNumber));
  const reviewAtMs = latestOwnerReviewApprovalAt(pullReviews, ownerId, headSha);
  let runAtMs = null;
  if (typeof client.latestOwnerApprovalRunAt === "function") {
    runAtMs = await client.latestOwnerApprovalRunAt(repository, {
      ownerId,
      prNumber,
      headSha,
    });
  } else if (typeof client.hasOwnerApprovalRun === "function") {
    const hasRun = await client.hasOwnerApprovalRun(repository, {
      ownerId,
      prNumber,
      headSha,
    });
    if (hasRun) runAtMs = 0;
  }
  const timestamps = [reviewAtMs, runAtMs].filter((ts) => ts !== null);
  if (timestamps.length === 0) {
    return { approved: false, approvedAtMs: null, reviews: pullReviews };
  }
  return {
    approved: true,
    approvedAtMs: Math.max(...timestamps),
    reviews: pullReviews,
  };
}

export async function checkOwnerApproved(
  client,
  repository,
  { ownerId = MAINTAINER_ID, prNumber, headSha },
) {
  const info = await checkOwnerApprovalInfo(client, repository, {
    ownerId,
    prNumber,
    headSha,
  });
  return info.approved;
}

async function approveSinglePull(client, repository, prNumber, headSha) {
  const pr = await client.getPull(repository, prNumber);
  if (pr.state !== "open" || pr.draft || pr.base?.ref !== "main") {
    throw new Error(`PR #${prNumber} must be open, non-draft, and target main`);
  }
  if (pr.head?.sha !== headSha) {
    throw new Error(
      `PR #${prNumber} head moved: expected ${headSha}, live is ${String(pr.head?.sha)}`,
    );
  }
  const [files, existingStatuses] = await Promise.all([
    client.listPullFiles(repository, prNumber),
    client.listCommitStatuses(repository, headSha),
  ]);
  const decision = evaluateGuard(files, { ownerApproved: true });
  if (guardStatusNeedsUpdate(existingStatuses, decision)) {
    await client.createCommitStatus(repository, headSha, {
      ...decision,
      context: CONTEXT,
    });
  }
  console.log(
    `Confirmed owner approval for #${prNumber} @ ${headSha} (guard: ${decision.state})`,
  );
}

/**
 * Finds open pull requests whose current head matches `sha`. GitHub's
 * `/commits/{sha}/pulls` returns empty for commits on external forks, so fall
 * back to listing open PRs when needed.
 */
export async function findOpenPullsAtHead(client, repository, sha) {
  const { data: pulls } = await client.request(
    `/repos/${repository}/commits/${sha}/pulls`,
  );
  const matchesHead = (pull) => pull.state === "open" && pull.head?.sha === sha;
  const direct = (Array.isArray(pulls) ? pulls : []).filter(matchesHead);
  if (direct.length > 0) return direct;
  const openPulls = await client.listOpenPulls(repository);
  return (Array.isArray(openPulls) ? openPulls : []).filter(matchesHead);
}

async function main() {
  const mode = process.argv[2] ?? "guard-sha";
  const repository = assertRepository(process.env.REPOSITORY);
  const sha = assertSha(process.env.HEAD_SHA, "HEAD_SHA");
  const ownerId = process.env.OWNER_ID
    ? Number(process.env.OWNER_ID)
    : MAINTAINER_ID;
  const client = createGitHubClient({ token: process.env.GH_TOKEN });

  if (mode === "owner-approve") {
    const prNumber = assertPrNumber(process.env.PR_NUMBER);
    await approveSinglePull(client, repository, prNumber, sha);
    return;
  }

  const open = await findOpenPullsAtHead(client, repository, sha);
  if (open.length === 0) {
    console.log("No open pull request at this head; nothing to guard.");
    return;
  }
  const existingStatuses = await client.listCommitStatuses(repository, sha);
  for (const pull of open) {
    const [files, ownerApproved] = await Promise.all([
      client.listPullFiles(repository, pull.number),
      checkOwnerApproved(client, repository, {
        ownerId,
        prNumber: pull.number,
        headSha: sha,
      }),
    ]);
    const decision = evaluateGuard(files, { ownerApproved });
    if (guardStatusNeedsUpdate(existingStatuses, decision)) {
      await client.createCommitStatus(repository, sha, {
        ...decision,
        context: CONTEXT,
      });
      console.log(
        `#${pull.number}: posted ${decision.state} - ${decision.description}`,
      );
    } else {
      console.log(
        `#${pull.number}: unchanged ${decision.state} - ${decision.description}`,
      );
    }
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  await main();
}
