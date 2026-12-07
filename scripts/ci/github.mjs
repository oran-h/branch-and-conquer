export const REPOSITORY_PATTERN =
  /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/(?!\.{1,2}$)[A-Za-z0-9_.-]{1,100}$/;
export const SHA_PATTERN = /^[a-f0-9]{40}$/;

export function isValidRepository(value) {
  return (
    typeof value === "string" &&
    REPOSITORY_PATTERN.test(value) &&
    !value.includes("..")
  );
}

export function isValidSha(value) {
  return typeof value === "string" && SHA_PATTERN.test(value);
}

export function isPositiveInt(value) {
  return Number.isSafeInteger(value) && value > 0;
}

export function assertRepository(value) {
  if (!isValidRepository(value)) {
    throw new Error(`Invalid repository: ${String(value)}`);
  }
  return value;
}

export function assertSha(value, label = "SHA") {
  if (!isValidSha(value)) {
    throw new Error(`Invalid ${label}: ${String(value)}`);
  }
  return value;
}

export function assertPrNumber(value) {
  const num = typeof value === "string" ? Number(value) : value;
  if (!isPositiveInt(num)) {
    throw new Error(`Invalid pull request number: ${String(value)}`);
  }
  return num;
}

export function expectedApprovalRunTitle(prNumber, headSha) {
  return `Owner approval #${assertPrNumber(prNumber)} @ ${assertSha(headSha, "head SHA")}`;
}

export function latestOwnerReviewApprovalAt(reviews, ownerId, headSha) {
  if (
    !Array.isArray(reviews) ||
    !isPositiveInt(ownerId) ||
    !isValidSha(headSha)
  ) {
    return null;
  }
  const ownerReviews = reviews.filter(
    (review) =>
      review?.user?.id === ownerId &&
      review.state !== "COMMENTED" &&
      review.state !== "PENDING",
  );
  if (ownerReviews.length === 0) return null;
  const sorted = [...ownerReviews].sort((a, b) => {
    const timeA = Date.parse(a.submitted_at ?? "") || 0;
    const timeB = Date.parse(b.submitted_at ?? "") || 0;
    if (timeA !== timeB) return timeA - timeB;
    return (a.id ?? 0) - (b.id ?? 0);
  });
  const latest = sorted[sorted.length - 1];
  if (latest.state !== "APPROVED" || latest.commit_id !== headSha) {
    return null;
  }
  const ts = Date.parse(latest.submitted_at ?? "");
  return Number.isFinite(ts) ? ts : 0;
}

export function hasOwnerReviewApproval(reviews, ownerId, headSha) {
  return latestOwnerReviewApprovalAt(reviews, ownerId, headSha) !== null;
}

export function matchesApprovalWorkflowRun(
  run,
  approvals,
  {
    ownerId,
    prNumber,
    headSha,
    workflowPath = ".github/workflows/owner-approve.yml",
    environmentName = "owner-pr-approval",
    defaultBranch = "main",
  },
) {
  if (!run || !Array.isArray(approvals)) return false;
  if (
    !isPositiveInt(ownerId) ||
    !isPositiveInt(prNumber) ||
    !isValidSha(headSha)
  ) {
    return false;
  }
  const expectedTitle = expectedApprovalRunTitle(prNumber, headSha);
  if (
    run.path !== workflowPath ||
    run.event !== "workflow_dispatch" ||
    run.head_branch !== defaultBranch ||
    run.status !== "completed" ||
    run.conclusion !== "success" ||
    run.display_title !== expectedTitle
  ) {
    return false;
  }
  return approvals.some(
    (approval) =>
      approval?.state === "approved" &&
      approval.user?.id === ownerId &&
      Array.isArray(approval.environments) &&
      approval.environments.some((env) => env?.name === environmentName),
  );
}

export function latestStatusForContext(statuses, context) {
  if (!Array.isArray(statuses)) return null;
  return statuses.find((status) => status?.context === context) ?? null;
}

export function latestCheckRunPassed(checkRuns, name = "check") {
  if (!Array.isArray(checkRuns)) return false;
  const matching = checkRuns.filter((run) => run?.name === name);
  if (matching.length === 0) return false;
  const sorted = [...matching].sort((a, b) => {
    const timeA = Date.parse(a.completed_at ?? a.started_at ?? "") || 0;
    const timeB = Date.parse(b.completed_at ?? b.started_at ?? "") || 0;
    if (timeA !== timeB) return timeA - timeB;
    return (a.id ?? 0) - (b.id ?? 0);
  });
  const latest = sorted[sorted.length - 1];
  return latest.status === "completed" && latest.conclusion === "success";
}

export function createGitHubClient({
  token,
  fetchImpl = fetch,
  apiOrigin = "https://api.github.com",
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
} = {}) {
  if (!token || typeof token !== "string") {
    throw new Error("GitHub token is required");
  }

  async function request(path, options = {}) {
    const { allowStatuses = [], body, ...rest } = options;
    const response = await fetchImpl(`${apiOrigin}${path}`, {
      ...rest,
      body: body === undefined ? undefined : JSON.stringify(body),
      headers: {
        accept: "application/vnd.github+json",
        authorization: `Bearer ${token}`,
        "x-github-api-version": "2022-11-28",
        ...(body !== undefined ? { "content-type": "application/json" } : {}),
        ...rest.headers,
      },
    });
    const text = response.status === 204 ? "" : await response.text();
    let data = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = text;
      }
    }
    if (!response.ok && !allowStatuses.includes(response.status)) {
      const detail =
        data && typeof data === "object" && typeof data.message === "string"
          ? `: ${data.message}`
          : "";
      throw new Error(`GitHub ${response.status} for ${path}${detail}`);
    }
    return { ok: response.ok, status: response.status, data };
  }

  async function paginate(path) {
    const items = [];
    const sep = path.includes("?") ? "&" : "?";
    for (let page = 1; ; page += 1) {
      const { data } = await request(`${path}${sep}per_page=100&page=${page}`);
      if (!Array.isArray(data)) {
        throw new Error(`Expected array response for ${path}`);
      }
      items.push(...data);
      if (data.length < 100) return items;
    }
  }

  async function graphql(query, variables = {}) {
    const { data } = await request("/graphql", {
      method: "POST",
      body: { query, variables },
    });
    if (data?.errors?.length) {
      throw new Error(
        `GitHub GraphQL error: ${data.errors.map((e) => e.message).join("; ")}`,
      );
    }
    return data?.data ?? null;
  }

  return {
    request,
    paginate,
    graphql,

    async getRef(repository, ref) {
      assertRepository(repository);
      const { status, data } = await request(
        `/repos/${repository}/git/ref/${ref}`,
        { allowStatuses: [404] },
      );
      return status === 404 ? null : data;
    },

    async getCommit(repository, sha) {
      assertRepository(repository);
      assertSha(sha, "commit SHA");
      const { status, data } = await request(
        `/repos/${repository}/git/commits/${sha}`,
        { allowStatuses: [404] },
      );
      return status === 404 ? null : data;
    },

    async listOpenPulls(repository) {
      assertRepository(repository);
      return paginate(
        `/repos/${repository}/pulls?state=open&sort=created&direction=asc`,
      );
    },

    async getPull(repository, prNumber) {
      assertRepository(repository);
      const num = assertPrNumber(prNumber);
      const { data } = await request(`/repos/${repository}/pulls/${num}`);
      return data;
    },

    async resolvePullMergeState(
      repository,
      prNumber,
      mainSha,
      { maxAttempts = 4, delayMs = 3_000 } = {},
    ) {
      assertRepository(repository);
      const num = assertPrNumber(prNumber);
      assertSha(mainSha, "main SHA");
      let pr = null;
      let mergeCommit = null;
      for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
        pr = await this.getPull(repository, num);
        if (pr.mergeable === false) {
          return { pr, mergeCommit: null };
        }
        if (isValidSha(pr.merge_commit_sha)) {
          mergeCommit = await this.getCommit(repository, pr.merge_commit_sha);
          const parents = Array.isArray(mergeCommit?.parents)
            ? mergeCommit.parents.map((p) => p?.sha)
            : [];
          if (
            parents.length === 2 &&
            parents[0] === mainSha &&
            parents[1] === pr.head?.sha
          ) {
            return { pr, mergeCommit };
          }
        } else {
          mergeCommit = null;
        }
        if (attempt < maxAttempts) {
          await sleep(delayMs);
        }
      }
      return { pr, mergeCommit };
    },

    async listPullFiles(repository, prNumber) {
      assertRepository(repository);
      const num = assertPrNumber(prNumber);
      return paginate(`/repos/${repository}/pulls/${num}/files`);
    },

    async listPullReviews(repository, prNumber) {
      assertRepository(repository);
      const num = assertPrNumber(prNumber);
      return paginate(`/repos/${repository}/pulls/${num}/reviews`);
    },

    async listPullCommits(repository, prNumber) {
      assertRepository(repository);
      const num = assertPrNumber(prNumber);
      return paginate(`/repos/${repository}/pulls/${num}/commits`);
    },

    async listIssueComments(repository, issueNumber) {
      assertRepository(repository);
      const num = assertPrNumber(issueNumber);
      return paginate(`/repos/${repository}/issues/${num}/comments`);
    },

    async createIssueComment(repository, issueNumber, body) {
      assertRepository(repository);
      const num = assertPrNumber(issueNumber);
      const { data } = await request(
        `/repos/${repository}/issues/${num}/comments`,
        { method: "POST", body: { body } },
      );
      return data;
    },

    async listCommitStatuses(repository, sha) {
      assertRepository(repository);
      assertSha(sha, "commit SHA");
      return paginate(`/repos/${repository}/commits/${sha}/statuses`);
    },

    async createCommitStatus(
      repository,
      sha,
      { context, state, description, target_url },
    ) {
      assertRepository(repository);
      assertSha(sha, "commit SHA");
      const { data } = await request(`/repos/${repository}/statuses/${sha}`, {
        method: "POST",
        body: {
          context,
          state,
          description: String(description).slice(0, 140),
          ...(target_url ? { target_url } : {}),
        },
      });
      return data;
    },

    async listCheckRuns(repository, sha) {
      assertRepository(repository);
      assertSha(sha, "commit SHA");
      const runs = [];
      for (let page = 1; ; page += 1) {
        const { data } = await request(
          `/repos/${repository}/commits/${sha}/check-runs?per_page=100&page=${page}`,
        );
        const batch = Array.isArray(data?.check_runs) ? data.check_runs : [];
        runs.push(...batch);
        if (batch.length < 100) return runs;
      }
    },

    async getUnresolvedReviewThreads(repository, prNumber) {
      assertRepository(repository);
      const num = assertPrNumber(prNumber);
      const [owner, name] = repository.split("/");
      const data = await graphql(
        `
          query ($owner: String!, $name: String!, $number: Int!) {
            repository(owner: $owner, name: $name) {
              pullRequest(number: $number) {
                reviewThreads(first: 100) {
                  pageInfo {
                    hasNextPage
                  }
                  nodes {
                    isResolved
                  }
                }
              }
            }
          }
        `,
        { owner, name, number: num },
      );
      const threads = data?.repository?.pullRequest?.reviewThreads;
      if (!threads) {
        return { unresolvedCount: 1, truncated: true, eligible: false };
      }
      const unresolvedCount = threads.nodes.filter(
        (node) => !node?.isResolved,
      ).length;
      const truncated = Boolean(threads.pageInfo?.hasNextPage);
      return {
        unresolvedCount,
        truncated,
        eligible: unresolvedCount === 0 && !truncated,
      };
    },

    async listWorkflowRuns(repository, workflowFile, query = "") {
      assertRepository(repository);
      const suffix = query ? `?${query}` : "";
      const { status, data } = await request(
        `/repos/${repository}/actions/workflows/${encodeURIComponent(workflowFile)}/runs${suffix}`,
        { allowStatuses: [404] },
      );
      if (status === 404) return [];
      return Array.isArray(data?.workflow_runs) ? data.workflow_runs : [];
    },

    async listRunApprovals(repository, runId) {
      assertRepository(repository);
      const { status, data } = await request(
        `/repos/${repository}/actions/runs/${runId}/approvals`,
        { allowStatuses: [404] },
      );
      if (status === 404 || !Array.isArray(data)) return [];
      return data;
    },

    async latestOwnerApprovalRunAt(
      repository,
      {
        ownerId,
        prNumber,
        headSha,
        workflowFile = "owner-approve.yml",
        workflowPath = ".github/workflows/owner-approve.yml",
        environmentName = "owner-pr-approval",
        defaultBranch = "main",
      },
    ) {
      const runs = await this.listWorkflowRuns(
        repository,
        workflowFile,
        `branch=${encodeURIComponent(defaultBranch)}&event=workflow_dispatch&status=completed&per_page=30`,
      );
      const expectedTitle = expectedApprovalRunTitle(prNumber, headSha);
      const candidates = runs.filter(
        (run) =>
          run.path === workflowPath &&
          run.conclusion === "success" &&
          run.display_title === expectedTitle,
      );
      let latestMs = null;
      for (const run of candidates) {
        const approvals = await this.listRunApprovals(repository, run.id);
        if (
          matchesApprovalWorkflowRun(run, approvals, {
            ownerId,
            prNumber,
            headSha,
            workflowPath,
            environmentName,
            defaultBranch,
          })
        ) {
          const ts = Date.parse(run.updated_at ?? run.created_at ?? "");
          const resolved = Number.isFinite(ts) ? ts : 0;
          if (latestMs === null || resolved > latestMs) {
            latestMs = resolved;
          }
        }
      }
      return latestMs;
    },

    async hasOwnerApprovalRun(repository, options) {
      return (
        (await this.latestOwnerApprovalRunAt(repository, options)) !== null
      );
    },

    async getFileContent(repository, path, ref) {
      assertRepository(repository);
      const { status, data } = await request(
        `/repos/${repository}/contents/${path}?ref=${encodeURIComponent(ref)}`,
        { allowStatuses: [404] },
      );
      if (status === 404 || !data || typeof data.content !== "string") {
        return null;
      }
      return {
        sha: data.sha,
        content: Buffer.from(data.content, "base64").toString("utf8"),
      };
    },

    async putFileContent(repository, path, { branch, message, content, sha }) {
      assertRepository(repository);
      const { data } = await request(`/repos/${repository}/contents/${path}`, {
        method: "PUT",
        body: {
          message,
          branch,
          content: Buffer.from(content, "utf8").toString("base64"),
          ...(sha ? { sha } : {}),
        },
      });
      return data;
    },

    async mergePull(
      repository,
      prNumber,
      { sha, mergeMethod = "squash", commitTitle, commitMessage } = {},
    ) {
      assertRepository(repository);
      const num = assertPrNumber(prNumber);
      assertSha(sha, "head SHA");
      return request(`/repos/${repository}/pulls/${num}/merge`, {
        method: "PUT",
        allowStatuses: [403, 405, 409, 422],
        body: {
          sha,
          merge_method: mergeMethod,
          ...(commitTitle ? { commit_title: commitTitle } : {}),
          ...(commitMessage ? { commit_message: commitMessage } : {}),
        },
      });
    },

    async dispatchWorkflow(
      repository,
      workflowFile,
      { ref = "main", inputs } = {},
    ) {
      assertRepository(repository);
      await request(
        `/repos/${repository}/actions/workflows/${encodeURIComponent(workflowFile)}/dispatches`,
        {
          method: "POST",
          body: {
            ref,
            ...(inputs ? { inputs } : {}),
          },
        },
      );
    },
  };
}
