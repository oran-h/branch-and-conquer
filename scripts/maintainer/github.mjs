import { execFileSync } from "node:child_process";
import { REPOSITORY, MAINTAINER_ID, MARKER } from "./receipt.mjs";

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
    ["auth", "token", "--hostname", "github.com", "--user", "oran-h"],
    {
      encoding: "utf8",
      env: personalEnvironment(process.env),
      stdio: ["ignore", "pipe", "pipe"],
    },
  ).trim();
  const api = client(token);
  const user = await api("/user");
  if (user.id !== MAINTAINER_ID || user.login !== "oran-h")
    throw new Error("Only the personal university account oran-h is allowed");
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
    if (comments.length < 100) break;
  }
  // Writers can edit other people's comments while preserving the original
  // author. Read the receipt body and its immutable edit metadata together.
  const receipts = result.filter(
    (comment) =>
      comment.user?.id === MAINTAINER_ID && comment.body?.startsWith(MARKER),
  );
  for (let start = 0; start < receipts.length; start += 100) {
    const batch = receipts.slice(start, start + 100);
    const ids = batch.map((comment) => comment.node_id).filter(Boolean);
    const response = ids.length
      ? await api("/graphql", "POST", {
          query:
            "query($ids:[ID!]!){nodes(ids:$ids){... on IssueComment{id body lastEditedAt author{... on User{databaseId}}}}}",
          variables: { ids },
        })
      : null;
    if (response?.errors?.length)
      throw new Error("Cannot verify receipt edit metadata");
    const nodes = new Map(
      (response?.data?.nodes ?? [])
        .filter(Boolean)
        .map((node) => [node.id, node]),
    );
    for (const comment of batch) {
      const node = nodes.get(comment.node_id);
      comment.unedited = Boolean(
        node &&
        node.lastEditedAt === null &&
        node.author?.databaseId === MAINTAINER_ID &&
        typeof node.body === "string",
      );
      if (node && typeof node.body === "string") comment.body = node.body;
    }
  }
  return result;
}

export async function filesFor(api, number) {
  const result = [];
  for (let page = 1; ; page++) {
    const files = await api(
      `${repoPath}/pulls/${number}/files?per_page=100&page=${page}`,
    );
    result.push(...files);
    if (result.length >= 3000)
      throw new Error(
        "PR exceeds complete file-list verification limits; split it into reviewable steps",
      );
    if (files.length < 100) return result;
  }
}

async function readyPullRequest(api, number) {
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
  return pr;
}

export async function candidate(api, number) {
  const pr = await readyPullRequest(api, number);
  const main = (await api(`${repoPath}/git/ref/heads/main`)).object.sha;
  const commit = await api(`${repoPath}/git/commits/${pr.merge_commit_sha}`);
  if (!currentCandidateParents(pr, commit, main))
    throw new Error("GitHub merge candidate changed; fetch the PR again");
  return { pr, tree: commit.tree.sha };
}

export function currentCandidateParents(pr, commit, main) {
  return Boolean(
    /^[a-f0-9]{40}$/.test(main ?? "") &&
    pr.base.sha === main &&
    commit?.parents?.length === 2 &&
    commit.parents[0].sha === main &&
    commit.parents[1].sha === pr.head.sha,
  );
}

/** Refresh a clean branch without accepting lagging metadata as test evidence. */
export async function branchUpdateCandidate(api, number) {
  const pr = await readyPullRequest(api, number);
  const main = (await api(`${repoPath}/git/ref/heads/main`)).object.sha;
  const commit = await api(`${repoPath}/git/commits/${pr.merge_commit_sha}`);
  if (
    !/^[a-f0-9]{40}$/.test(main) ||
    commit.parents.length !== 2 ||
    !/^[a-f0-9]{40}$/.test(commit.parents[0].sha) ||
    commit.parents[1].sha !== pr.head.sha
  )
    throw new Error("Branch update needs a clean current-head merge candidate");
  const parent = commit.parents[0].sha;
  if (parent !== main) {
    const ancestry = await api(`${repoPath}/compare/${parent}...${main}`);
    if (ancestry.behind_by !== 0 || ancestry.merge_base_commit?.sha !== parent)
      throw new Error("Cached candidate base is outside live main history");
  }
  const fresh = await readyPullRequest(api, number);
  if (
    fresh.head.sha !== pr.head.sha ||
    fresh.merge_commit_sha !== pr.merge_commit_sha ||
    (await api(`${repoPath}/git/ref/heads/main`)).object.sha !== main
  )
    throw new Error("PR or main changed before branch update; inspect again");
  // Both base.sha and the synthetic merge may be cached. An old main ancestor
  // permits requesting GitHub's normal expected-head update, whose server-side
  // merge still rejects current conflicts. It never establishes test evidence.
  return { pr: fresh, main };
}
