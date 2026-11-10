export const REPOSITORY = "dk8827/branch-and-conquer";
export const MAINTAINER_ID = 121302433;
export const MARKER = "<!-- bac-local-verification:v1 -->";
export const REQUIRED = [
  "pnpm check",
  "node --test scripts/game-history.test.mjs",
  "node --test scripts/maintainer/*.test.mjs",
  "pnpm test:browser",
  "pnpm test:production",
];

export function matchingReceipt(pr, tree, comments) {
  if (pr.state !== "open" || pr.draft || pr.base.ref !== "main") return null;
  for (const comment of [...comments].reverse()) {
    if (comment.user?.id !== MAINTAINER_ID || !comment.body?.startsWith(MARKER))
      continue;
    const json = comment.body.match(/```json\n([\s\S]*?)\n```/);
    if (!json) continue;
    try {
      const receipt = JSON.parse(json[1]);
      if (
        receipt.schema === 1 &&
        receipt.repository === REPOSITORY &&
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
        REQUIRED.every((command) =>
          receipt.checks?.some(
            (check) => check.command === command && check.exitCode === 0,
          ),
        )
      )
        return { receipt, comment };
    } catch {
      // Invalid, incomplete, and older receipts cannot satisfy the merge gate.
      return null;
    }
  }
  return null;
}
