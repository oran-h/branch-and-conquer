import { browserTiming, requirementsDigest } from "./policy.mjs";

// Only a merge that passed the current receipt/native approval/GitHub gates
// records this binding. Retained files are independently rehashed by the caller.
export function candidateEvidenceMatches(
  proof,
  result,
  requirements,
  harness,
  image,
) {
  try {
    return Boolean(
      proof &&
      result?.passed &&
      !result.evidenceOrigin &&
      /^[a-f0-9]{40}$/.test(result.merge ?? "") &&
      [
        "pr",
        "head",
        "base",
        "merge",
        "tree",
        "buildDigest",
        "logDigest",
        "harnessDigest",
        "imageId",
        "requirementsDigest",
        "completedAt",
      ].every(
        (key) => result[key] !== undefined && proof[key] === result[key],
      ) &&
      result.harnessDigest === harness &&
      result.imageId === image &&
      result.requirementsDigest === requirementsDigest(requirements) &&
      requirements.commands.every((command) => {
        const checks = result.checks?.filter(
          (check) => check.command === command,
        );
        return checks?.length === 1 && checks[0].exitCode === 0;
      }) &&
      browserTiming(result.checks, requirements.fullMatch).seconds <=
        requirements.browserBudgetSeconds &&
      (!requirements.fullMatch || result.fullMatch === true),
    );
  } catch {
    return false;
  }
}
