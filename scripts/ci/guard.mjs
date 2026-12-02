import { pathToFileURL } from "node:url";
import { needsControlReview, requirementsFor } from "../maintainer/policy.mjs";

export const CONTEXT = "guard";

// Pure decision shared by the workflow and the negative tests.
// Runs only from trusted code on the default branch; PR content is data, never code.
export function evaluateGuard(files) {
  const requirements = requirementsFor(files);
  if (requirements.suspicious.length > 0) {
    return {
      state: "failure",
      description: `${requirements.suspicious.length} suspicious finding(s); owner review required`,
    };
  }
  if (needsControlReview(requirements)) {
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

async function github(path, options = {}) {
  const response = await fetch(`https://api.github.com${path}`, {
    ...options,
    headers: {
      accept: "application/vnd.github+json",
      authorization: `Bearer ${process.env.GH_TOKEN}`,
      "x-github-api-version": "2022-11-28",
      ...(options.body ? { "content-type": "application/json" } : {}),
    },
  });
  if (!response.ok) throw new Error(`GitHub ${response.status} for ${path}`);
  return response.status === 204 ? null : response.json();
}

async function pullFiles(repository, number) {
  const files = [];
  for (let page = 1; ; page += 1) {
    const batch = await github(
      `/repos/${repository}/pulls/${number}/files?per_page=100&page=${page}`,
    );
    files.push(...batch);
    if (batch.length < 100) return files;
  }
}

async function main() {
  const repository = process.env.REPOSITORY;
  const sha = process.env.HEAD_SHA;
  if (
    !/^[\w.-]+\/[\w.-]+$/.test(repository ?? "") ||
    !/^[a-f0-9]{40}$/.test(sha ?? "")
  ) {
    throw new Error("REPOSITORY and HEAD_SHA are required");
  }
  const pulls = await github(`/repos/${repository}/commits/${sha}/pulls`);
  const open = pulls.filter(
    (pull) => pull.state === "open" && pull.head.sha === sha,
  );
  if (open.length === 0) {
    console.log("No open pull request at this head; nothing to guard.");
    return;
  }
  for (const pull of open) {
    const decision = evaluateGuard(await pullFiles(repository, pull.number));
    await github(`/repos/${repository}/statuses/${sha}`, {
      method: "POST",
      body: JSON.stringify({ ...decision, context: CONTEXT }),
    });
    console.log(`#${pull.number}: ${decision.state} - ${decision.description}`);
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  await main();
}
