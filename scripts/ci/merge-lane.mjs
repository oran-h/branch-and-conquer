import { appendFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { MAINTAINER_ID, requirementsFor } from "../maintainer/policy.mjs";
import { freezeBlocks, readFreezeState } from "./freeze.mjs";
import {
  assertPrNumber,
  assertRepository,
  assertSha,
  createGitHubClient,
  isPositiveInt,
  isValidSha,
  latestCheckRunPassed,
  latestStatusForContext,
} from "./github.mjs";
import {
  CONTEXT as GUARD_CONTEXT,
  checkOwnerApprovalInfo,
  checkOwnerApproved,
  evaluateGuard,
  guardStatusNeedsUpdate,
} from "./guard.mjs";

export const MERGE_GATE_CONTEXT = "merge-gate";
export const RETRY_COOLDOWN_MS = 6 * 60 * 60 * 1000;
export const DEFAULT_REVIEW_BOT_LOGIN = "bac-review-bot[bot]";

const REVIEW_GATE_MARKER_RE =
  /<!--\s*bac-review:v1:kind=pr:pr=(\d+):sha=([a-f0-9]{40}):verdict=(changes_requested|commented|clean)\s*-->/i;

function isTrustedReviewBotAuthor(
  user,
  { reviewBotLogin = DEFAULT_REVIEW_BOT_LOGIN, ownerId = MAINTAINER_ID } = {},
) {
  if (!user) return false;
  if (
    typeof reviewBotLogin === "string" &&
    reviewBotLogin.length > 0 &&
    user.type === "Bot" &&
    user.login === reviewBotLogin
  ) {
    return true;
  }
  return isPositiveInt(ownerId) && user.id === ownerId;
}

export function evaluateReviewBotGate({
  prNumber,
  headSha,
  reviews = [],
  comments = [],
  ownerApprovedAtMs = null,
  reviewBotLogin = DEFAULT_REVIEW_BOT_LOGIN,
  ownerId = MAINTAINER_ID,
} = {}) {
  if (!isPositiveInt(prNumber) || !isValidSha(headSha)) {
    return { blocked: false, overriddenByOwner: false, verdict: null };
  }
  const entries = [];

  if (Array.isArray(reviews)) {
    for (const review of reviews) {
      if (
        !isTrustedReviewBotAuthor(review?.user, { reviewBotLogin, ownerId })
      ) {
        continue;
      }
      const body = typeof review?.body === "string" ? review.body : "";
      const match = REVIEW_GATE_MARKER_RE.exec(body);
      let verdict = null;
      if (match) {
        if (
          Number(match[1]) !== prNumber ||
          match[2].toLowerCase() !== headSha
        ) {
          continue;
        }
        verdict = match[3].toLowerCase();
      } else if (
        review?.user?.type === "Bot" &&
        review?.commit_id === headSha &&
        review?.state === "CHANGES_REQUESTED"
      ) {
        verdict = "changes_requested";
      }
      if (!verdict) continue;
      const atMs = Date.parse(review?.submitted_at ?? "") || 0;
      entries.push({ verdict, atMs, id: review?.id ?? 0 });
    }
  }

  if (Array.isArray(comments)) {
    for (const comment of comments) {
      if (
        !isTrustedReviewBotAuthor(comment?.user, { reviewBotLogin, ownerId })
      ) {
        continue;
      }
      const body = typeof comment?.body === "string" ? comment.body : "";
      const match = REVIEW_GATE_MARKER_RE.exec(body);
      if (!match) continue;
      if (Number(match[1]) !== prNumber || match[2].toLowerCase() !== headSha) {
        continue;
      }
      const atMs = Date.parse(comment?.created_at ?? "") || 0;
      entries.push({
        verdict: match[3].toLowerCase(),
        atMs,
        id: comment?.id ?? 0,
      });
    }
  }

  if (entries.length === 0) {
    return { blocked: false, overriddenByOwner: false, verdict: null };
  }

  entries.sort((a, b) => {
    if (a.atMs !== b.atMs) return a.atMs - b.atMs;
    if (a.verdict !== b.verdict) {
      if (b.verdict === "changes_requested") return -1;
      if (a.verdict === "changes_requested") return 1;
    }
    return a.id - b.id;
  });

  const latest = entries[entries.length - 1];
  if (latest.verdict !== "changes_requested") {
    return {
      blocked: false,
      overriddenByOwner: false,
      verdict: latest.verdict,
    };
  }

  const overridden =
    ownerApprovedAtMs !== null &&
    Number.isFinite(ownerApprovedAtMs) &&
    ownerApprovedAtMs > latest.atMs;

  if (overridden) {
    return {
      blocked: false,
      overriddenByOwner: true,
      verdict: latest.verdict,
    };
  }

  return {
    blocked: true,
    overriddenByOwner: false,
    verdict: latest.verdict,
    reason: "Automated review requested changes on current head commit",
  };
}

export function baseTag(baseSha) {
  return `[base:${String(baseSha).slice(0, 7)}]`;
}

export function failureCommentMarker({
  prNumber,
  headSha,
  baseSha,
  reasonCode,
}) {
  return `<!-- bac-merge-lane:v1:${prNumber}:${headSha}:${baseSha}:${reasonCode} -->`;
}

export function hasCommentMarker(comments, marker) {
  return (
    Array.isArray(comments) &&
    comments.some(
      (comment) =>
        typeof comment?.body === "string" && comment.body.includes(marker),
    )
  );
}

export function sortPullsOldestFirst(pulls) {
  return [...pulls].sort((a, b) => {
    const timeA = Date.parse(a.created_at ?? "") || 0;
    const timeB = Date.parse(b.created_at ?? "") || 0;
    if (timeA !== timeB) return timeA - timeB;
    return (a.number ?? 0) - (b.number ?? 0);
  });
}

export function assessCandidate({
  pr,
  mainSha,
  mergeCommit,
  ownerApproved,
  checkPassed,
  guardDecision,
  reviewThreads,
  reviewGate,
  freezeState,
  lastGateStatus,
  requirements,
  nowMs = Date.now(),
}) {
  if (!pr || pr.state !== "open" || pr.draft || pr.base?.ref !== "main") {
    return {
      eligible: false,
      reasonCode: "not-open-main-pr",
      reason: "Pull request is closed, draft, or does not target main",
    };
  }
  const headSha = pr.head?.sha;
  if (!isValidSha(headSha) || !isValidSha(mainSha)) {
    return {
      eligible: false,
      reasonCode: "invalid-sha",
      reason: "Missing valid head or main SHA",
    };
  }

  const freezeResult = freezeBlocks(freezeState, {
    prNumber: pr.number,
    headSha,
  });
  if (freezeResult.blocked) {
    return {
      eligible: false,
      reasonCode: "frozen",
      reason: freezeResult.reason,
    };
  }

  if (!ownerApproved) {
    return {
      eligible: false,
      reasonCode: "needs-owner-approval",
      reason: "Owner approval on current head commit is required",
    };
  }

  if (!guardDecision || guardDecision.state !== "success") {
    return {
      eligible: false,
      reasonCode: "guard-blocked",
      reason: guardDecision?.description ?? "PR guard did not pass",
    };
  }

  if (!checkPassed) {
    return {
      eligible: false,
      reasonCode: "check-not-green",
      reason: "Required CI check has not passed on current head",
    };
  }

  if (!reviewThreads?.eligible) {
    return {
      eligible: false,
      reasonCode: "unresolved-threads",
      reason: reviewThreads?.truncated
        ? "Review thread list truncated; cannot verify all threads resolved"
        : `${reviewThreads?.unresolvedCount ?? "Unresolved"} review thread(s) remain open`,
    };
  }

  if (reviewGate?.blocked) {
    return {
      eligible: false,
      reasonCode: "review-changes-requested",
      reason:
        reviewGate.reason ??
        "Automated review requested changes on current head commit",
    };
  }

  if (pr.mergeable === false) {
    return {
      eligible: false,
      reasonCode: "merge-conflict",
      reason: "Pull request has merge conflicts with main",
    };
  }

  const mergeSha = pr.merge_commit_sha;
  const parents = Array.isArray(mergeCommit?.parents)
    ? mergeCommit.parents.map((p) => p?.sha)
    : [];
  const treeSha = mergeCommit?.tree?.sha;
  if (
    !isValidSha(mergeSha) ||
    !mergeCommit ||
    mergeCommit.sha !== mergeSha ||
    parents.length !== 2 ||
    parents[0] !== mainSha ||
    parents[1] !== headSha ||
    !isValidSha(treeSha)
  ) {
    return {
      eligible: false,
      reasonCode: "stale-merge-commit",
      reason: "Merge commit is missing or stale relative to live main",
    };
  }

  if (
    lastGateStatus?.state === "failure" &&
    typeof lastGateStatus.description === "string" &&
    lastGateStatus.description.includes(baseTag(mainSha))
  ) {
    const failedAt = Date.parse(lastGateStatus.created_at ?? "");
    if (Number.isFinite(failedAt) && nowMs - failedAt < RETRY_COOLDOWN_MS) {
      return {
        eligible: false,
        reasonCode: "recent-gate-failure",
        reason:
          "Skipping PR after recent merge-gate failure on same head and base",
      };
    }
  }

  return {
    eligible: true,
    reasonCode: "eligible",
    reason: "Eligible for merge-lane verification",
    candidate: {
      prNumber: pr.number,
      headSha,
      baseSha: mainSha,
      mergeSha,
      treeSha,
      fullMatch: Boolean(requirements?.fullMatch),
      repairAllowed: Boolean(freezeResult.repairAllowed),
    },
  };
}

async function gatherPullFacts(
  client,
  repository,
  {
    pr,
    mainSha,
    ownerId,
    reviewBotLogin = DEFAULT_REVIEW_BOT_LOGIN,
    freezeState,
    postGuardStatus = false,
    pollMergeRef = true,
    nowMs = Date.now(),
  },
) {
  const headSha = pr.head?.sha;
  const approvalInfo = await checkOwnerApprovalInfo(client, repository, {
    ownerId,
    prNumber: pr.number,
    headSha,
  });
  const ownerApproved = approvalInfo.approved;

  if (!ownerApproved) {
    return {
      ownerApproved: false,
      facts: null,
      assessment: assessCandidate({
        pr,
        mainSha,
        mergeCommit: null,
        ownerApproved: false,
        checkPassed: false,
        guardDecision: null,
        reviewThreads: {
          eligible: false,
          unresolvedCount: 0,
          truncated: false,
        },
        reviewGate: null,
        freezeState,
        lastGateStatus: null,
        requirements: null,
        nowMs,
      }),
    };
  }

  const [mergeState, files, checkRuns, statuses, reviewThreads, comments] =
    await Promise.all([
      client.resolvePullMergeState(repository, pr.number, mainSha, {
        maxAttempts: pollMergeRef ? 4 : 1,
      }),
      client.listPullFiles(repository, pr.number),
      client.listCheckRuns(repository, headSha),
      client.listCommitStatuses(repository, headSha),
      client.getUnresolvedReviewThreads(repository, pr.number),
      typeof client.listIssueComments === "function"
        ? client.listIssueComments(repository, pr.number)
        : Promise.resolve([]),
    ]);

  const fullPr = mergeState.pr;
  const mergeCommit = mergeState.mergeCommit;
  const requirements = requirementsFor(files);
  const guardDecision = evaluateGuard(files, { ownerApproved });
  const reviewGate = evaluateReviewBotGate({
    prNumber: pr.number,
    headSha,
    reviews: approvalInfo.reviews,
    comments,
    ownerApprovedAtMs: approvalInfo.approvedAtMs,
    reviewBotLogin,
    ownerId,
  });

  // Only the plan job updates guard so guard and merge-gate keep distinct status issuers.
  if (postGuardStatus && guardStatusNeedsUpdate(statuses, guardDecision)) {
    await client.createCommitStatus(repository, headSha, {
      context: GUARD_CONTEXT,
      ...guardDecision,
    });
  }

  const checkPassed = latestCheckRunPassed(checkRuns, "check");
  const lastGateStatus = latestStatusForContext(statuses, MERGE_GATE_CONTEXT);

  const facts = {
    pr: fullPr,
    mainSha,
    mergeCommit,
    ownerApproved,
    checkPassed,
    guardDecision,
    reviewThreads,
    reviewGate,
    freezeState,
    lastGateStatus,
    requirements,
    nowMs,
  };
  return { ownerApproved: true, facts, assessment: assessCandidate(facts) };
}

export async function planLane(
  client,
  {
    repository,
    ownerId = MAINTAINER_ID,
    reviewBotLogin = DEFAULT_REVIEW_BOT_LOGIN,
    dryRun = false,
    nowMs = Date.now(),
  },
) {
  assertRepository(repository);
  const mainRef = await client.getRef(repository, "heads/main");
  const mainSha = mainRef?.object?.sha;
  if (!isValidSha(mainSha)) {
    throw new Error("Could not resolve heads/main SHA");
  }

  const freezeRecord = await readFreezeState(client, repository);
  const openPulls = sortPullsOldestFirst(
    await client.listOpenPulls(repository),
  );
  const assessments = [];
  let selected = null;
  let moreApproved = false;

  for (const pr of openPulls) {
    if (pr.draft || pr.base?.ref !== "main") {
      assessments.push({
        prNumber: pr.number,
        eligible: false,
        reasonCode: "not-open-main-pr",
      });
      continue;
    }

    if (selected) {
      const approved = await checkOwnerApproved(client, repository, {
        ownerId,
        prNumber: pr.number,
        headSha: pr.head?.sha,
      });
      if (approved) {
        moreApproved = true;
        break;
      }
      continue;
    }

    const { assessment } = await gatherPullFacts(client, repository, {
      pr,
      mainSha,
      ownerId,
      reviewBotLogin,
      freezeState: freezeRecord.state,
      postGuardStatus: !dryRun,
      pollMergeRef: true,
      nowMs,
    });
    assessments.push({
      prNumber: pr.number,
      eligible: assessment.eligible,
      reasonCode: assessment.reasonCode,
      reason: assessment.reason,
    });
    if (assessment.eligible) {
      selected = assessment.candidate;
    }
  }

  return {
    mainSha,
    freeze: freezeRecord,
    candidate: selected,
    hasMoreApproved: moreApproved,
    assessments,
  };
}

async function postDeduplicatedComment(
  client,
  repository,
  { prNumber, marker, body },
) {
  const comments = await client.listIssueComments(repository, prNumber);
  if (hasCommentMarker(comments, marker)) return false;
  await client.createIssueComment(repository, prNumber, `${marker}\n${body}`);
  return true;
}

async function dispatchNextRoundIfNeeded(
  client,
  repository,
  { hasMoreApproved, workflowFile = "merge-lane.yml" },
) {
  if (!hasMoreApproved || typeof client.dispatchWorkflow !== "function") {
    return false;
  }
  try {
    await client.dispatchWorkflow(repository, workflowFile, { ref: "main" });
    return true;
  } catch (error) {
    console.warn(
      `Warning: could not dispatch follow-up ${workflowFile} run (cron will reconcile): ${error.message}`,
    );
    return false;
  }
}

export async function landCandidate(
  client,
  {
    repository,
    ownerId = MAINTAINER_ID,
    reviewBotLogin = DEFAULT_REVIEW_BOT_LOGIN,
    dryRun = false,
    candidate,
    hasMoreApproved = false,
    verifyOutcome,
    runUrl = "",
    workflowFile = "merge-lane.yml",
    nowMs = Date.now(),
  },
) {
  assertRepository(repository);
  if (!candidate) {
    return { action: "no-candidate" };
  }
  const prNumber = assertPrNumber(candidate.prNumber);
  const headSha = assertSha(candidate.headSha, "candidate headSha");
  const baseSha = assertSha(candidate.baseSha, "candidate baseSha");
  const mergeSha = assertSha(candidate.mergeSha, "candidate mergeSha");
  const treeSha = assertSha(candidate.treeSha, "candidate treeSha");

  if (dryRun) {
    return {
      action: "dry-run",
      prNumber,
      verifyOutcome,
    };
  }

  if (verifyOutcome !== "success") {
    const description = `Merge-lane verification failed ${baseTag(baseSha)}`;
    await client.createCommitStatus(repository, headSha, {
      context: MERGE_GATE_CONTEXT,
      state: "failure",
      description,
      target_url: runUrl || undefined,
    });
    const marker = failureCommentMarker({
      prNumber,
      headSha,
      baseSha,
      reasonCode: "verify-failed",
    });
    const link = runUrl ? ` See [workflow run](${runUrl}).` : "";
    await postDeduplicatedComment(client, repository, {
      prNumber,
      marker,
      body: `Merge-lane verification failed for \`${headSha.slice(0, 7)}\` against \`main\` \`${baseSha.slice(0, 7)}\`.${link}`,
    });
    await dispatchNextRoundIfNeeded(client, repository, {
      hasMoreApproved,
      workflowFile,
    });
    return { action: "verify-failed", prNumber };
  }

  const mainRef = await client.getRef(repository, "heads/main");
  const liveMainSha = mainRef?.object?.sha;
  if (liveMainSha !== baseSha) {
    await dispatchNextRoundIfNeeded(client, repository, {
      hasMoreApproved: true,
      workflowFile,
    });
    return {
      action: "stale-aborted",
      reason: `main moved from ${baseSha} to ${String(liveMainSha)}`,
    };
  }

  const freezeRecord = await readFreezeState(client, repository);
  const pr = await client.getPull(repository, prNumber);
  const { assessment } = await gatherPullFacts(client, repository, {
    pr,
    mainSha: liveMainSha,
    ownerId,
    reviewBotLogin,
    freezeState: freezeRecord.state,
    postGuardStatus: false,
    pollMergeRef: false,
    nowMs,
  });

  if (
    !assessment.eligible ||
    assessment.candidate.headSha !== headSha ||
    assessment.candidate.mergeSha !== mergeSha ||
    assessment.candidate.treeSha !== treeSha
  ) {
    return {
      action: "stale-aborted",
      reason: assessment.eligible
        ? "Candidate head, merge, or tree SHA changed since plan"
        : assessment.reason,
    };
  }

  await client.createCommitStatus(repository, headSha, {
    context: MERGE_GATE_CONTEXT,
    state: "success",
    description: `Verified ${baseTag(baseSha)}`,
    target_url: runUrl || undefined,
  });

  const cleanTitle = String(pr.title ?? "").trim();
  const commitTitle = cleanTitle
    ? cleanTitle.endsWith(`(#${prNumber})`)
      ? cleanTitle
      : `${cleanTitle} (#${prNumber})`
    : undefined;

  const mergeResult = await client.mergePull(repository, prNumber, {
    sha: headSha,
    mergeMethod: "squash",
    commitTitle,
  });
  if (!mergeResult.ok) {
    await client.createCommitStatus(repository, headSha, {
      context: MERGE_GATE_CONTEXT,
      state: "failure",
      description: `Merge rejected (${mergeResult.status}) ${baseTag(baseSha)}`,
      target_url: runUrl || undefined,
    });
    const marker = failureCommentMarker({
      prNumber,
      headSha,
      baseSha,
      reasonCode: `merge-rejected-${mergeResult.status}`,
    });
    const link = runUrl ? ` See [workflow run](${runUrl}).` : "";
    const isFork =
      Boolean(pr.head?.repo?.fork) ||
      (Boolean(pr.head?.repo?.full_name) &&
        pr.head.repo.full_name !== repository);
    const detail =
      mergeResult.status === 403 && isFork
        ? " Cross-repo fork PRs may require manual maintainer merge or GitHub App permissions."
        : "";
    await postDeduplicatedComment(client, repository, {
      prNumber,
      marker,
      body: `Merge-lane could not merge \`${headSha.slice(0, 7)}\` onto \`main\` \`${baseSha.slice(0, 7)}\` (HTTP ${mergeResult.status}).${detail}${link}`,
    });
    await dispatchNextRoundIfNeeded(client, repository, {
      hasMoreApproved,
      workflowFile,
    });
    return {
      action: "merge-rejected",
      status: mergeResult.status,
    };
  }

  const mergedSha = mergeResult.data?.sha;
  const landedCommit = isValidSha(mergedSha)
    ? await client.getCommit(repository, mergedSha)
    : null;
  const landedParents = Array.isArray(landedCommit?.parents)
    ? landedCommit.parents.map((p) => p?.sha)
    : [];
  const treeMatches =
    landedCommit &&
    landedParents.length === 1 &&
    landedParents[0] === baseSha &&
    landedCommit.tree?.sha === treeSha;

  if (!treeMatches) {
    const marker = failureCommentMarker({
      prNumber,
      headSha,
      baseSha,
      reasonCode: "post-merge-mismatch",
    });
    await postDeduplicatedComment(client, repository, {
      prNumber,
      marker,
      body: `Warning: post-merge commit \`${String(mergedSha)}\` did not match expected parent \`${baseSha.slice(0, 7)}\` and tree \`${treeSha.slice(0, 7)}\`. Owner inspection required.`,
    });
    throw new Error(
      `Post-merge verification failed for ${String(mergedSha)} (expected parent ${baseSha}, tree ${treeSha})`,
    );
  }

  const dispatchedNext = await dispatchNextRoundIfNeeded(client, repository, {
    hasMoreApproved,
    workflowFile,
  });

  return { action: "merged", prNumber, sha: mergedSha, dispatchedNext };
}

function writeGitHubOutput(entries) {
  const outputPath = process.env.GITHUB_OUTPUT;
  if (!outputPath) return;
  const lines = Object.entries(entries).map(
    ([key, value]) => `${key}=${String(value ?? "")}`,
  );
  appendFileSync(outputPath, `${lines.join("\n")}\n`, "utf8");
}

async function main() {
  const command = process.argv[2];
  const repository = assertRepository(process.env.REPOSITORY);
  const ownerId = process.env.OWNER_ID
    ? Number(process.env.OWNER_ID)
    : MAINTAINER_ID;
  const reviewBotLogin =
    process.env.REVIEW_BOT_LOGIN || DEFAULT_REVIEW_BOT_LOGIN;
  const mode = process.env.MERGE_LANE_MODE ?? "dry-run";
  const dryRun = mode !== "active";
  const client = createGitHubClient({ token: process.env.GH_TOKEN });

  if (command === "plan") {
    const result = await planLane(client, {
      repository,
      ownerId,
      reviewBotLogin,
      dryRun,
    });
    console.log(
      JSON.stringify({
        mainSha: result.mainSha,
        frozen: Boolean(result.freeze?.state?.frozen ?? true),
        candidatePr: result.candidate?.prNumber ?? null,
        hasMoreApproved: result.hasMoreApproved,
        evaluatedPulls: result.assessments.length,
      }),
    );
    writeGitHubOutput({
      has_candidate: result.candidate ? "true" : "false",
      has_more_approved: result.hasMoreApproved ? "true" : "false",
      candidate_json: result.candidate ? JSON.stringify(result.candidate) : "",
      pr_number: result.candidate?.prNumber ?? "",
      merge_sha: result.candidate?.mergeSha ?? "",
      tree_sha: result.candidate?.treeSha ?? "",
      full_match: result.candidate?.fullMatch ? "true" : "false",
    });
    return;
  }

  if (command === "land") {
    const rawCandidate = process.env.CANDIDATE_JSON;
    const candidate = rawCandidate ? JSON.parse(rawCandidate) : null;
    const hasMoreApproved = process.env.HAS_MORE_APPROVED === "true";
    const verifyOutcome = process.env.VERIFY_OUTCOME ?? "failure";
    const runUrl = process.env.RUN_URL ?? "";
    const result = await landCandidate(client, {
      repository,
      ownerId,
      reviewBotLogin,
      dryRun,
      candidate,
      hasMoreApproved,
      verifyOutcome,
      runUrl,
    });
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  throw new Error(`Unknown merge-lane command: ${String(command)}`);
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  await main();
}
