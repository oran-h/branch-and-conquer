import { execFileSync } from "node:child_process";
import { REPOSITORY, MAINTAINER_ID } from "./receipt.mjs";

export function personalEnvironment(source, token) {
  const env = { ...source };
  for (const key of [
    "GH_TOKEN",
    "GITHUB_TOKEN",
    "GH_ENTERPRISE_TOKEN",
    "GITHUB_ENTERPRISE_TOKEN",
    "GH_HOST",
  ])
    delete env[key];
  if (token) env.GH_TOKEN = token;
  return env;
}

export function client(token, retryDelayMs = 1000) {
  return async function api(path, method = "GET", body) {
    for (let attempt = 0; ; attempt++) {
      try {
        const response = await fetch(`https://api.github.com${path}`, {
          method,
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: "application/vnd.github+json",
            "Content-Type": "application/json",
            "X-GitHub-Api-Version": "2022-11-28",
          },
          ...(body ? { body: JSON.stringify(body) } : {}),
        });
        if (!response.ok) {
          const error = new Error(
            `GitHub ${method} ${path}: ${response.status}`,
          );
          error.retryable = response.status >= 500;
          throw error;
        }
        return response.status === 204 ? null : await response.json();
      } catch (error) {
        // A closed idle connection is safe to retry for reads. Never repeat a
        // merge, comment, or other mutation whose response may have been lost.
        if (
          method !== "GET" ||
          attempt >= 2 ||
          error.retryable === false ||
          (error.retryable === undefined && !(error instanceof TypeError))
        )
          throw error;
        await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
      }
    }
  };
}

export async function personalClient() {
  const token = execFileSync(
    "gh",
    ["auth", "token", "--hostname", "github.com", "--user", "dk8827"],
    {
      encoding: "utf8",
      env: personalEnvironment(process.env),
      stdio: ["ignore", "pipe", "pipe"],
    },
  ).trim();
  const api = client(token);
  const user = await api("/user");
  if (user.id !== MAINTAINER_ID || user.login !== "dk8827")
    throw new Error("Only the personal university account dk8827 is allowed");
  return { api, token };
}

export const repoPath = `/repos/${REPOSITORY}`;
export async function commentsFor(api, number) {
  const result = [];
  for (let page = 1; ; page++) {
    const comments = await api(
      `${repoPath}/issues/${number}/comments?per_page=100&page=${page}`,
    );
    result.push(...comments);
    if (comments.length < 100) return result;
  }
}

export async function candidate(api, number) {
  if (!/^[1-9][0-9]*$/.test(String(number)))
    throw new Error("Invalid PR number");
  let pr;
  for (let attempt = 0; attempt < 4; attempt++) {
    pr = await api(`${repoPath}/pulls/${number}`);
    if (pr.mergeable !== null) break;
    await new Promise((resolve) => setTimeout(resolve, 1500));
  }
  if (
    pr.state !== "open" ||
    pr.draft ||
    pr.base.ref !== "main" ||
    pr.mergeable !== true ||
    !/^[a-f0-9]{40}$/.test(pr.merge_commit_sha ?? "")
  )
    throw new Error("PR must be ready, mergeable, and target main");
  const commit = await api(`${repoPath}/git/commits/${pr.merge_commit_sha}`);
  if (
    commit.parents.length !== 2 ||
    commit.parents[0].sha !== pr.base.sha ||
    commit.parents[1].sha !== pr.head.sha
  )
    throw new Error("GitHub merge candidate changed; fetch the PR again");
  return { pr, tree: commit.tree.sha };
}
