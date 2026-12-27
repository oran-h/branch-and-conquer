import { appendFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { assertRepository, assertSha, isValidSha } from "./github.mjs";

/**
 * Decides whether `nightly-verification.yml` should execute deep verification
 * or skip immediately when `main` has not advanced since the last green run (#1046).
 */
export function evaluateNightlyGate({
  currentSha,
  lastGreenSha = null,
  forceRun = false,
}) {
  const head = assertSha(currentSha, "current SHA");
  const forced = forceRun === true || forceRun === "true";
  if (forced) {
    return {
      shouldRun: true,
      reason: "manual-force",
      currentSha: head,
      lastGreenSha: isValidSha(lastGreenSha) ? lastGreenSha : null,
    };
  }
  if (isValidSha(lastGreenSha) && lastGreenSha === head) {
    return {
      shouldRun: false,
      reason: "main-unchanged",
      currentSha: head,
      lastGreenSha,
    };
  }
  return {
    shouldRun: true,
    reason: isValidSha(lastGreenSha) ? "main-advanced" : "no-prior-green-run",
    currentSha: head,
    lastGreenSha: isValidSha(lastGreenSha) ? lastGreenSha : null,
  };
}

export async function fetchLastSuccessfulWorkflowSha({
  repository,
  workflowFile = "nightly-verification.yml",
  branch = "main",
  token,
  fetchImpl = fetch,
}) {
  const repo = assertRepository(repository);
  if (
    typeof workflowFile !== "string" ||
    !/^[a-z0-9._-]+\.yml$/.test(workflowFile)
  ) {
    throw new Error(`Invalid workflow file: ${String(workflowFile)}`);
  }
  const url = `https://api.github.com/repos/${repo}/actions/workflows/${encodeURIComponent(workflowFile)}/runs?branch=${encodeURIComponent(branch)}&status=success&per_page=1`;
  const headers = {
    Accept: "application/vnd.github+json",
    "User-Agent": "branch-and-conquer-nightly-gate",
    "X-GitHub-Api-Version": "2022-11-28",
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetchImpl(url, { headers });
  if (res.status === 404) return null;
  if (!res.ok) {
    throw new Error(
      `Failed to query workflow runs (${res.status} ${res.statusText})`,
    );
  }
  const payload = await res.json();
  const candidate = payload?.workflow_runs?.[0]?.head_sha;
  return isValidSha(candidate) ? candidate : null;
}

async function main() {
  const repository = assertRepository(process.env.REPOSITORY);
  const currentSha = assertSha(process.env.EXPECTED_SHA, "EXPECTED_SHA");
  const forceRun = process.env.FORCE_RUN === "true";
  let lastGreenSha = null;
  if (!forceRun) {
    lastGreenSha = await fetchLastSuccessfulWorkflowSha({
      repository,
      token: process.env.GH_TOKEN,
    });
  }
  const decision = evaluateNightlyGate({
    currentSha,
    lastGreenSha,
    forceRun,
  });
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(
      process.env.GITHUB_OUTPUT,
      `should_run=${decision.shouldRun ? "true" : "false"}\n` +
        `gate_reason=${decision.reason}\n`,
      "utf8",
    );
  }
  console.log(JSON.stringify(decision));
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  await main();
}
