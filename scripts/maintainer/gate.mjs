import { readFile } from "node:fs/promises";
import { client, commentsFor, repoPath } from "./github.mjs";
import { matchingReceipt, REPOSITORY } from "./receipt.mjs";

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
if (pr.state !== "open" || pr.base.ref !== "main") process.exit(0);
const merge = /^[a-f0-9]{40}$/.test(pr.merge_commit_sha ?? "")
  ? await api(`${repoPath}/git/commits/${pr.merge_commit_sha}`)
  : null;
const parentsMatch =
  merge?.parents.length === 2 &&
  merge.parents[0].sha === pr.base.sha &&
  merge.parents[1].sha === pr.head.sha;
const matched =
  parentsMatch && pr.mergeable === true
    ? matchingReceipt(pr, merge.tree.sha, await commentsFor(api, number))
    : null;
// Always fetch current PR metadata; webhook payloads may describe an older head.
const fresh = await api(`${repoPath}/pulls/${number}`);
if (
  fresh.head.sha !== pr.head.sha ||
  fresh.base.sha !== pr.base.sha ||
  fresh.merge_commit_sha !== pr.merge_commit_sha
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
        : "A maintainer must review this exact revision and run the full local suite. Drafts, changed bases, missing checks, and student-authored receipts cannot pass. No test code runs in this GitHub job.",
    },
  });
}
console.log(
  matched ? "Verified maintainer receipt" : "Merge gate remains closed",
);
