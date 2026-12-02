import { readFile } from "node:fs/promises";
import {
  client,
  commentsFor,
  filesFor,
  repoPath,
  currentCandidateParents,
} from "./github.mjs";
import {
  matchingReceipt,
  REPOSITORY,
  MAINTAINER_ID,
  MARKER,
} from "./receipt.mjs";
import { requirementsFor } from "./policy.mjs";

if (process.env.GITHUB_REPOSITORY !== REPOSITORY)
  throw new Error("Unexpected repository");
const api = client(process.env.GH_TOKEN);
const event = JSON.parse(await readFile(process.env.GITHUB_EVENT_PATH, "utf8"));
const number =
  event.pull_request?.number ??
  event.issue?.number ??
  Number(event.inputs?.pull_request);
if (!Number.isSafeInteger(number)) throw new Error("Missing PR number");
const pr = await api(`${repoPath}/pulls/${number}`);
if (pr.state !== "open" || pr.base.ref !== "main") {
  // Owner-only dispatch against completed maintenance can verify the Actions
  // token's receipt-metadata access after a gate update, without a dummy PR,
  // editing evidence, or creating checks on a closed contribution.
  if (event.inputs?.pull_request && pr.base.ref === "main") {
    const comments = await commentsFor(api, number);
    if (
      !comments.some(
        (comment) =>
          comment.user?.id === MAINTAINER_ID &&
          comment.unedited &&
          comment.body.startsWith(MARKER),
      )
    )
      throw new Error(
        "No readable unedited maintainer receipt for metadata smoke verification",
      );
    console.log(
      "Verified Actions receipt-metadata access; no closed-PR checks were created",
    );
  }
  process.exit(0);
}
const merge = /^[a-f0-9]{40}$/.test(pr.merge_commit_sha ?? "")
  ? await api(`${repoPath}/git/commits/${pr.merge_commit_sha}`)
  : null;
const main = (await api(`${repoPath}/git/ref/heads/main`)).object.sha;
const parentsMatch = currentCandidateParents(pr, merge, main);
const requirements = requirementsFor(await filesFor(api, number));
const matched =
  parentsMatch && pr.mergeable === true
    ? matchingReceipt(
        pr,
        merge.tree.sha,
        await commentsFor(api, number),
        requirements,
      )
    : null;
// Always fetch current PR metadata; webhook payloads may describe an older head.
const fresh = await api(`${repoPath}/pulls/${number}`);
if (
  fresh.head.sha !== pr.head.sha ||
  fresh.base.sha !== pr.base.sha ||
  fresh.merge_commit_sha !== pr.merge_commit_sha ||
  (await api(`${repoPath}/git/ref/heads/main`)).object.sha !== main
)
  throw new Error("PR changed while verifying; retry against its new revision");
for (const sha of new Set([
  pr.head.sha,
  ...(parentsMatch ? [pr.merge_commit_sha] : []),
])) {
  await api(`${repoPath}/check-runs`, "POST", {
    name: "validate",
    head_sha: sha,
    status: "completed",
    conclusion: matched ? "success" : "failure",
    details_url: matched
      ? matched.comment.html_url
      : `https://github.com/${REPOSITORY}/pull/${number}`,
    output: {
      title: matched
        ? "Full local verification passed"
        : "Local verification required",
      summary: matched
        ? `Maintainer receipt verifies head ${pr.head.sha}, base ${pr.base.sha}, and merge ${pr.merge_commit_sha}. All required checks ran locally. [Evidence](${matched.comment.html_url}).`
        : "A maintainer must review this exact revision and run the full local suite. Drafts, changed bases, missing checks, and contributor-authored receipts cannot pass. No test code runs in this GitHub job.",
    },
  });
}
console.log(
  matched ? "Verified maintainer receipt" : "Merge gate remains closed",
);
