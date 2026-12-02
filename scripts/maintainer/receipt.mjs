import {
  POLICY_VERSION,
  browserTiming,
  requirementsFor,
  requirementsDigest,
  matchingControlReview,
  needsControlReview,
} from "./policy.mjs";
export { REQUIRED } from "./policy.mjs";
export const REPOSITORY = "oran-h/branch-and-conquer";
export const MAINTAINER_ID = 229341262;
export const MARKER = "<!-- bac-local-verification:v1 -->";
export function matchingReceipt(
  pr,
  tree,
  comments,
  requirements = requirementsFor([]),
) {
  if (pr.state !== "open" || pr.draft || pr.base.ref !== "main") return null;
  for (const comment of [...comments].reverse()) {
    if (
      comment.user?.id !== MAINTAINER_ID ||
      comment.unedited !== true ||
      !comment.body?.startsWith(MARKER)
    )
      continue;
    const json = comment.body.match(/```json\n([\s\S]*?)\n```/);
    if (!json) continue;
    try {
      const receipt = JSON.parse(json[1]);
      if (
        receipt.schema === 1 &&
        receipt.repository === REPOSITORY &&
        receipt.policyVersion === POLICY_VERSION &&
        receipt.requirementsDigest === requirementsDigest(requirements) &&
        receipt.pr === pr.number &&
        receipt.head === pr.head.sha &&
        receipt.base === pr.base.sha &&
        receipt.merge === pr.merge_commit_sha &&
        receipt.tree === tree &&
        /^[a-f0-9]{64}$/.test(receipt.buildDigest ?? "") &&
        /^[a-f0-9]{64}$/.test(receipt.logDigest ?? "") &&
        Number.isFinite(Date.parse(receipt.completedAt)) &&
        receipt.reviewed === true &&
        Array.isArray(receipt.checks) &&
        receipt.checks.every(
          (check) => check.exitCode === 0 && typeof check.command === "string",
        ) &&
        requirements.commands.every((command) =>
          receipt.checks?.some(
            (check) => check.command === command && check.exitCode === 0,
          ),
        ) &&
        browserTiming(receipt.checks, receipt.fullMatch === true).seconds <=
          requirements.browserBudgetSeconds &&
        (!requirements.fullMatch ||
          (receipt.fullMatch === true &&
            Number.isSafeInteger(receipt.matchEvidence?.passedTests) &&
            receipt.matchEvidence.passedTests > 0 &&
            /^[a-f0-9]{64}$/.test(receipt.matchEvidence.reportDigest ?? ""))) &&
        (!needsControlReview(requirements) ||
          matchingControlReview(receipt.controlReview, pr, tree, requirements))
      )
        return { receipt, comment };
    } catch {
      // Invalid, incomplete, and older receipts cannot satisfy the merge gate.
      return null;
    }
  }
  return null;
}
