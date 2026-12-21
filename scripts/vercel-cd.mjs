#!/usr/bin/env node
// Trusted Vercel REST API workflow client for CD production:
// - preflight: read-only check of token, org/team scope, project, and live target
// - verify-link: ensures `.vercel/project.json` matches expected org/project
// - parse-deploy: validates `vercel deploy --format=json` and staged state
// - record: resolves the live PROMOTED deployment to restore on failure
// - promote: promotes staged deployment via REST API and verifies live alias
// - rollback: restores recorded deployment via Vercel rollback API on failure
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import {
  normalizeUrl,
  resolveLiveProductionDeployment,
} from "./vercel-previous.mjs";

const ALLOWED_API_HOST = "api.vercel.com";
const DEFAULT_PRODUCTION_HOST = "branch-and-conquer.vercel.app";
const DEFAULT_PROJECT_PREFIX = "branch-and-conquer-";
const DEFAULT_TIMEOUT_MS = 300_000;
const DEFAULT_POLL_INTERVAL_MS = 2_000;

export function resolveApiOrigin(raw, { allowTestOrigin = false } = {}) {
  if (!raw) {
    const fallback = new URL("http://localhost");
    fallback.protocol = "https:";
    fallback.hostname = ALLOWED_API_HOST;
    fallback.port = "";
    return fallback.origin;
  }
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error(`Invalid VERCEL_API_ORIGIN: ${raw}`);
  }
  if (!allowTestOrigin) {
    if (
      parsed.protocol !== "https:" ||
      parsed.hostname !== ALLOWED_API_HOST ||
      parsed.port !== "" ||
      parsed.pathname !== "/" ||
      parsed.search !== "" ||
      parsed.hash !== ""
    ) {
      throw new Error(
        `Disallowed VERCEL_API_ORIGIN: expected https for ${ALLOWED_API_HOST}`,
      );
    }
  }
  return parsed.origin;
}

export function validateContext(env = process.env, options = {}) {
  const token = typeof env.VERCEL_TOKEN === "string" ? env.VERCEL_TOKEN : "";
  if (!token || /\s/.test(token)) {
    throw new Error(
      "VERCEL_TOKEN must be a non-empty token without whitespace",
    );
  }
  const orgId = typeof env.VERCEL_ORG_ID === "string" ? env.VERCEL_ORG_ID : "";
  if (!/^team_[A-Za-z0-9]+$/.test(orgId)) {
    throw new Error("VERCEL_ORG_ID must be a team scope identifier (team_...)");
  }
  const projectId =
    typeof env.VERCEL_PROJECT_ID === "string" ? env.VERCEL_PROJECT_ID : "";
  if (!/^(?:prj_[A-Za-z0-9]+|[a-z0-9][a-z0-9._-]*)$/.test(projectId)) {
    throw new Error("VERCEL_PROJECT_ID must be a valid project ID or name");
  }
  const resolvedProjectId =
    typeof env.VERCEL_RESOLVED_PROJECT_ID === "string" &&
    /^prj_[A-Za-z0-9]+$/.test(env.VERCEL_RESOLVED_PROJECT_ID)
      ? env.VERCEL_RESOLVED_PROJECT_ID
      : "";
  const productionHost =
    typeof env.PRODUCTION_HOST === "string" && env.PRODUCTION_HOST.length > 0
      ? env.PRODUCTION_HOST
      : DEFAULT_PRODUCTION_HOST;
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(productionHost)) {
    throw new Error(`Invalid PRODUCTION_HOST: ${productionHost}`);
  }
  const projectPrefix =
    typeof env.PROJECT_PREFIX === "string" && env.PROJECT_PREFIX.length > 0
      ? env.PROJECT_PREFIX
      : DEFAULT_PROJECT_PREFIX;
  const apiOrigin = resolveApiOrigin(
    options.apiOrigin ?? env.VERCEL_API_ORIGIN,
    { allowTestOrigin: Boolean(options.allowTestOrigin) },
  );
  return {
    token,
    orgId,
    projectId,
    resolvedProjectId,
    productionHost,
    projectPrefix,
    apiOrigin,
  };
}

export async function vercelRequest(
  ctx,
  method,
  path,
  {
    query = {},
    body,
    omitTeamId = false,
    allowStatuses = [],
    maxGetAttempts = 3,
    fetchImpl = fetch,
    sleep = defaultSleep,
  } = {},
) {
  const url = new URL(path, ctx.apiOrigin);
  if (!omitTeamId) {
    url.searchParams.set("teamId", ctx.orgId);
  }
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== null && value !== "") {
      url.searchParams.set(key, String(value));
    }
  }

  const headers = {
    Authorization: `Bearer ${ctx.token}`,
    Accept: "application/json",
  };
  let serializedBody;
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    serializedBody = JSON.stringify(body);
  }

  const attempts = method === "GET" ? Math.max(1, maxGetAttempts) : 1;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    let response;
    try {
      response = await fetchImpl(url.toString(), {
        method,
        headers,
        body: serializedBody,
      });
    } catch (error) {
      if (attempt < attempts) {
        await sleep(attempt * 500);
        continue;
      }
      throw new Error(
        `Vercel API ${method} ${url.pathname} network error: ${error.message}`,
      );
    }

    const rawText = await response.text();
    let data = null;
    if (rawText) {
      try {
        data = JSON.parse(rawText);
      } catch {
        data = { rawText };
      }
    }

    if (response.ok || allowStatuses.includes(response.status)) {
      return { status: response.status, ok: response.ok, data };
    }

    if (
      attempt < attempts &&
      (response.status === 429 || response.status >= 500)
    ) {
      const retryAfter = Number(response.headers?.get?.("retry-after"));
      const delay = Number.isFinite(retryAfter)
        ? Math.min(Math.max(retryAfter * 1000, 500), 5_000)
        : attempt * 1_000;
      await sleep(delay);
      continue;
    }

    const apiCode = data?.error?.code ? ` (${data.error.code})` : "";
    const apiMessage =
      data?.error?.message ??
      (typeof data?.rawText === "string"
        ? data.rawText.slice(0, 200)
        : "request failed");
    throw new Error(
      `Vercel API ${method} ${url.pathname} failed with HTTP ${response.status}${apiCode}: ${apiMessage}`,
    );
  }
}

export async function runPreflight(
  ctx,
  {
    fetchImpl = fetch,
    sleep = defaultSleep,
    now = () => Date.now(),
    vercelJson = null,
    log = console.log,
  } = {},
) {
  const { data: project } = await vercelRequest(
    ctx,
    "GET",
    `/v9/projects/${encodeURIComponent(ctx.projectId)}`,
    { query: { rollbackInfo: "true" }, fetchImpl, sleep },
  );

  if (project.accountId !== ctx.orgId) {
    throw new Error(
      `Project ${project.id} belongs to ${project.accountId}, expected ${ctx.orgId}`,
    );
  }
  const matchesProject = ctx.projectId.startsWith("prj_")
    ? project.id === ctx.projectId
    : project.name === ctx.projectId || project.id === ctx.projectId;
  if (!matchesProject) {
    throw new Error(
      `Resolved project ${project.name ?? project.id} (${project.id}) does not match expected ${ctx.projectId}`,
    );
  }

  if (project.rollingRelease) {
    throw new Error(
      `Project ${project.name} (${project.id}) has rollingRelease enabled, which is unsupported by direct promote`,
    );
  }

  const lastReq = project.lastAliasRequest;
  if (
    lastReq &&
    (lastReq.jobStatus === "pending" || lastReq.jobStatus === "in-progress") &&
    Number.isFinite(lastReq.requestedAt) &&
    now() - lastReq.requestedAt < 10 * 60_000
  ) {
    throw new Error(
      `Project ${project.name} (${project.id}) has an active ${lastReq.type ?? "alias"} job (${lastReq.jobStatus}) for ${lastReq.toDeploymentId}`,
    );
  }

  const { data: liveDeployment } = await vercelRequest(
    ctx,
    "GET",
    `/v13/deployments/${encodeURIComponent(ctx.productionHost)}`,
    { fetchImpl, sleep },
  );

  const live = resolveLiveProductionDeployment({
    project,
    liveDeployment,
    productionHost: ctx.productionHost,
    expectedOrgId: ctx.orgId,
    expectedProjectId: ctx.projectId,
    projectPrefix: ctx.projectPrefix,
  });

  const { data: deploymentList } = await vercelRequest(
    ctx,
    "GET",
    "/v7/deployments",
    {
      query: {
        projectId: project.id,
        target: "production",
        state: "READY",
        limit: 3,
      },
      fetchImpl,
      sleep,
    },
  );
  if (!Array.isArray(deploymentList?.deployments)) {
    throw new Error(
      "Unexpected response from Vercel GET /v7/deployments during preflight",
    );
  }

  const teamCheck = await vercelRequest(
    ctx,
    "GET",
    `/teams/${encodeURIComponent(ctx.orgId)}`,
    { omitTeamId: true, allowStatuses: [403], fetchImpl, sleep },
  );
  let tokenScope;
  if (teamCheck.status === 200) {
    if (teamCheck.data?.id !== ctx.orgId) {
      throw new Error(
        `Team lookup returned ${teamCheck.data?.id}, expected ${ctx.orgId}`,
      );
    }
    tokenScope = `team-or-account (${teamCheck.data.slug ?? ctx.orgId})`;
  } else {
    tokenScope = "project-scoped";
  }

  if (vercelJson && !isMainGitDeploymentDisabled(vercelJson)) {
    throw new Error(
      "vercel.json must keep git.deploymentEnabled (or git.deploymentEnabled.main) set to false",
    );
  }

  log(
    `preflight: project=${project.name} (${project.id}) org=${project.accountId} token=${tokenScope} live=${live.id} (${live.url})`,
  );
  return {
    resolvedProjectId: project.id,
    projectName: project.name,
    orgId: project.accountId,
    liveDeployment: live,
    tokenScope,
  };
}

export function isMainGitDeploymentDisabled(vercelJson) {
  const enabled = vercelJson?.git?.deploymentEnabled;
  return enabled === false || enabled?.main === false;
}

export function verifyLinkedProject(ctx, linkData) {
  if (!linkData || typeof linkData !== "object") {
    throw new Error("Missing or invalid .vercel/project.json payload");
  }
  if (linkData.orgId !== ctx.orgId) {
    throw new Error(
      `.vercel/project.json orgId ${linkData.orgId} does not match VERCEL_ORG_ID ${ctx.orgId}`,
    );
  }
  const expectedId =
    ctx.resolvedProjectId ||
    (ctx.projectId.startsWith("prj_") ? ctx.projectId : "");
  if (expectedId && linkData.projectId !== expectedId) {
    throw new Error(
      `.vercel/project.json projectId ${linkData.projectId} does not match expected ${expectedId}`,
    );
  }
  return linkData;
}

export async function runParseDeploy(
  ctx,
  deployOutput,
  { fetchImpl = fetch, sleep = defaultSleep } = {},
) {
  const payload =
    typeof deployOutput === "string" ? JSON.parse(deployOutput) : deployOutput;
  if (!payload || typeof payload !== "object") {
    throw new Error("Unrecognized JSON output from vercel deploy");
  }
  const stagedId = typeof payload.id === "string" ? payload.id.trim() : "";
  const stagedUrl = normalizeUrl(payload.url);
  if (!stagedId || !stagedUrl || !stagedUrl.endsWith(".vercel.app")) {
    throw new Error(
      `Invalid staged deployment fields in deploy output (id=${stagedId}, url=${payload.url})`,
    );
  }
  if (payload.readyState !== "READY") {
    throw new Error(
      `Staged deployment ${stagedId} has readyState=${payload.readyState}, expected READY`,
    );
  }
  if (payload.target !== "production") {
    throw new Error(
      `Staged deployment ${stagedId} has target=${payload.target}, expected production`,
    );
  }

  const projectId = ctx.resolvedProjectId || ctx.projectId;
  const [{ data: staged }, { data: live }] = await Promise.all([
    vercelRequest(
      ctx,
      "GET",
      `/v13/deployments/${encodeURIComponent(stagedId)}`,
      { fetchImpl, sleep },
    ),
    vercelRequest(
      ctx,
      "GET",
      `/v13/deployments/${encodeURIComponent(ctx.productionHost)}`,
      { fetchImpl, sleep },
    ),
  ]);

  if (
    projectId.startsWith("prj_") &&
    staged.projectId &&
    staged.projectId !== projectId
  ) {
    throw new Error(
      `Staged deployment ${stagedId} belongs to project ${staged.projectId}, expected ${projectId}`,
    );
  }
  const stagedOwner = staged.team?.id ?? staged.ownerId;
  if (stagedOwner && stagedOwner !== ctx.orgId) {
    throw new Error(
      `Staged deployment ${stagedId} belongs to ${stagedOwner}, expected ${ctx.orgId}`,
    );
  }
  if (staged.readyState !== "READY" || staged.target !== "production") {
    throw new Error(
      `Staged deployment ${stagedId} server state invalid (readyState=${staged.readyState}, target=${staged.target})`,
    );
  }
  if (live?.id === stagedId || staged.readySubstate === "PROMOTED") {
    throw new Error(
      `Staged deployment ${stagedId} is already promoted; --skip-domain did not isolate the upload`,
    );
  }
  return { stagedId, stagedUrl };
}

export async function runRecord(
  ctx,
  { stagedId = "", stagedUrl = "" } = {},
  { fetchImpl = fetch, sleep = defaultSleep } = {},
) {
  const projectRef = ctx.resolvedProjectId || ctx.projectId;
  const [{ data: project }, { data: liveDeployment }] = await Promise.all([
    vercelRequest(
      ctx,
      "GET",
      `/v9/projects/${encodeURIComponent(projectRef)}`,
      { query: { rollbackInfo: "true" }, fetchImpl, sleep },
    ),
    vercelRequest(
      ctx,
      "GET",
      `/v13/deployments/${encodeURIComponent(ctx.productionHost)}`,
      { fetchImpl, sleep },
    ),
  ]);

  const previous = resolveLiveProductionDeployment({
    project,
    liveDeployment,
    productionHost: ctx.productionHost,
    stagedId,
    stagedUrl,
    expectedOrgId: ctx.orgId,
    expectedProjectId: projectRef,
    projectPrefix: ctx.projectPrefix,
  });

  return { previousId: previous.id, previousUrl: previous.url };
}

export async function runPromote(
  ctx,
  {
    stagedId,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    pollIntervalMs = DEFAULT_POLL_INTERVAL_MS,
    onPromoteDispatch = () => {},
  },
  { fetchImpl = fetch, sleep = defaultSleep, now = () => Date.now() } = {},
) {
  if (!stagedId) {
    throw new Error("STAGED_ID is required to promote");
  }
  const projectRef = ctx.resolvedProjectId || ctx.projectId;
  const startedAt = now();
  await onPromoteDispatch();

  await vercelRequest(
    ctx,
    "POST",
    `/v10/projects/${encodeURIComponent(projectRef)}/promote/${encodeURIComponent(stagedId)}`,
    { body: {}, allowStatuses: [200, 201, 202], fetchImpl, sleep },
  );

  const project = await waitForAliasRequest(
    ctx,
    projectRef,
    {
      expectedType: "promote",
      targetDeploymentId: stagedId,
      startedAt,
      timeoutMs,
      pollIntervalMs,
    },
    { fetchImpl, sleep, now },
  );

  const { data: live } = await vercelRequest(
    ctx,
    "GET",
    `/v13/deployments/${encodeURIComponent(ctx.productionHost)}`,
    { fetchImpl, sleep },
  );
  if (live?.id !== stagedId) {
    throw new Error(
      `Promotion finished for ${stagedId}, but ${ctx.productionHost} serves ${live?.id ?? "unknown"}`,
    );
  }
  return {
    promotedId: stagedId,
    projectId: project.id,
    liveUrl: normalizeUrl(live.url),
  };
}

export async function runRollback(
  ctx,
  {
    previousId,
    stagedId = "",
    description = "Automated rollback after CD verification failure",
    timeoutMs = DEFAULT_TIMEOUT_MS,
    pollIntervalMs = DEFAULT_POLL_INTERVAL_MS,
  },
  {
    fetchImpl = fetch,
    sleep = defaultSleep,
    now = () => Date.now(),
    log = console.log,
  } = {},
) {
  if (!previousId) {
    throw new Error("PREVIOUS_ID is required for rollback");
  }
  const projectRef = ctx.resolvedProjectId || ctx.projectId;
  let [{ data: project }, { data: live }] = await Promise.all([
    vercelRequest(
      ctx,
      "GET",
      `/v9/projects/${encodeURIComponent(projectRef)}`,
      { query: { rollbackInfo: "true" }, fetchImpl, sleep },
    ),
    vercelRequest(
      ctx,
      "GET",
      `/v13/deployments/${encodeURIComponent(ctx.productionHost)}`,
      { fetchImpl, sleep },
    ),
  ]);

  if (
    stagedId &&
    project.lastAliasRequest?.type === "promote" &&
    project.lastAliasRequest?.toDeploymentId === stagedId &&
    (project.lastAliasRequest?.jobStatus === "pending" ||
      project.lastAliasRequest?.jobStatus === "in-progress")
  ) {
    try {
      project = await waitForAliasRequest(
        ctx,
        projectRef,
        {
          expectedType: "promote",
          targetDeploymentId: stagedId,
          startedAt: project.lastAliasRequest.requestedAt ?? now(),
          timeoutMs: Math.min(60_000, timeoutMs),
          pollIntervalMs,
        },
        { fetchImpl, sleep, now },
      );
    } catch {
      // Proceed to inspect live alias and roll back if needed.
    }
    ({ data: live } = await vercelRequest(
      ctx,
      "GET",
      `/v13/deployments/${encodeURIComponent(ctx.productionHost)}`,
      { fetchImpl, sleep },
    ));
  }

  const targetProdId = project.targets?.production?.id;
  if (
    live?.id === previousId &&
    (!targetProdId || targetProdId === previousId)
  ) {
    log(`rollback: ${ctx.productionHost} still serves ${previousId}; skipping`);
    return { rolledBack: false, liveId: previousId };
  }

  const startedAt = now();
  await vercelRequest(
    ctx,
    "POST",
    `/v1/projects/${encodeURIComponent(projectRef)}/rollback/${encodeURIComponent(previousId)}`,
    {
      query: { description },
      body: {},
      allowStatuses: [200, 201, 202],
      fetchImpl,
      sleep,
    },
  );

  await waitForAliasRequest(
    ctx,
    projectRef,
    {
      expectedType: "rollback",
      targetDeploymentId: previousId,
      startedAt,
      timeoutMs,
      pollIntervalMs,
    },
    { fetchImpl, sleep, now },
  );

  const { data: restored } = await vercelRequest(
    ctx,
    "GET",
    `/v13/deployments/${encodeURIComponent(ctx.productionHost)}`,
    { fetchImpl, sleep },
  );
  if (restored?.id !== previousId) {
    throw new Error(
      `Rollback completed for ${previousId}, but ${ctx.productionHost} serves ${restored?.id ?? "unknown"}`,
    );
  }
  log(`rollback: restored ${ctx.productionHost} to ${previousId}`);
  return { rolledBack: true, liveId: previousId };
}

async function waitForAliasRequest(
  ctx,
  projectRef,
  { expectedType, targetDeploymentId, startedAt, timeoutMs, pollIntervalMs },
  { fetchImpl, sleep, now },
) {
  const deadline = now() + timeoutMs;
  for (;;) {
    const { data: project } = await vercelRequest(
      ctx,
      "GET",
      `/v9/projects/${encodeURIComponent(projectRef)}`,
      { query: { rollbackInfo: "true" }, fetchImpl, sleep },
    );
    const req = project.lastAliasRequest;
    const matchesTarget =
      req &&
      req.type === expectedType &&
      req.toDeploymentId === targetDeploymentId &&
      (!Number.isFinite(req.requestedAt) ||
        req.requestedAt >= startedAt - 60_000);

    if (matchesTarget) {
      if (req.jobStatus === "succeeded") return project;
      if (req.jobStatus === "failed") {
        throw new Error(
          `Vercel ${expectedType} job failed for deployment ${targetDeploymentId}`,
        );
      }
      if (req.jobStatus === "skipped") {
        if (project.targets?.production?.id === targetDeploymentId) {
          return project;
        }
        throw new Error(
          `Vercel ${expectedType} job was skipped without updating production to ${targetDeploymentId}`,
        );
      }
      if (req.jobStatus !== "pending" && req.jobStatus !== "in-progress") {
        throw new Error(
          `Unexpected Vercel ${expectedType} jobStatus "${req.jobStatus}" for ${targetDeploymentId}`,
        );
      }
    }

    if (now() >= deadline) {
      throw new Error(
        `Timed out waiting for Vercel ${expectedType} to ${targetDeploymentId}`,
      );
    }
    await sleep(pollIntervalMs);
  }
}

function writeGithubEnv(entries, envFile = process.env.GITHUB_ENV) {
  if (!envFile) return;
  const lines = Object.entries(entries).map(([key, value]) => {
    const str = String(value);
    if (/[\r\n]/.test(str)) {
      throw new Error(`Invalid newline in GITHUB_ENV value for ${key}`);
    }
    return `${key}=${str}\n`;
  });
  appendFileSync(envFile, lines.join(""), "utf8");
}

function defaultSleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main() {
  const [command, arg] = process.argv.slice(2);
  const ctx = validateContext(process.env);

  switch (command) {
    case "preflight": {
      const vercelJson = existsSync("vercel.json")
        ? JSON.parse(readFileSync("vercel.json", "utf8"))
        : null;
      const result = await runPreflight(ctx, { vercelJson });
      writeGithubEnv({
        VERCEL_RESOLVED_PROJECT_ID: result.resolvedProjectId,
      });
      return 0;
    }
    case "verify-link": {
      const linkPath = arg ?? ".vercel/project.json";
      const linkData = JSON.parse(readFileSync(linkPath, "utf8"));
      const verified = verifyLinkedProject(ctx, linkData);
      console.log(
        `verify-link: linked project=${verified.projectId} org=${verified.orgId}`,
      );
      return 0;
    }
    case "parse-deploy": {
      if (!arg) throw new Error("Usage: vercel-cd.mjs parse-deploy <file>");
      const result = await runParseDeploy(ctx, readFileSync(arg, "utf8"));
      writeGithubEnv({
        STAGED_ID: result.stagedId,
        STAGED_URL: result.stagedUrl,
      });
      console.log(`staged: ${result.stagedId} (${result.stagedUrl})`);
      return 0;
    }
    case "record": {
      const result = await runRecord(ctx, {
        stagedId: process.env.STAGED_ID ?? "",
        stagedUrl: process.env.STAGED_URL ?? "",
      });
      writeGithubEnv({
        PREVIOUS_ID: result.previousId,
        PREVIOUS_URL: result.previousUrl,
      });
      console.log(
        `Will restore ${result.previousId} (${result.previousUrl}) if the live check fails`,
      );
      return 0;
    }
    case "promote": {
      const result = await runPromote(ctx, {
        stagedId: process.env.STAGED_ID ?? "",
        onPromoteDispatch: () => writeGithubEnv({ PROMOTE_REQUESTED: "true" }),
      });
      console.log(
        `promoted: ${result.promotedId} (${result.liveUrl}) on ${ctx.productionHost}`,
      );
      return 0;
    }
    case "rollback": {
      await runRollback(ctx, {
        previousId: process.env.PREVIOUS_ID ?? "",
        stagedId: process.env.STAGED_ID ?? "",
        description: `Rollback ${process.env.GITHUB_SHA ?? "failed release"} to ${process.env.PREVIOUS_ID ?? "previous"}`,
      });
      return 0;
    }
    default:
      throw new Error(
        `Unknown vercel-cd subcommand "${command ?? ""}". Expected preflight|verify-link|parse-deploy|record|promote|rollback`,
      );
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  process.exitCode = await main();
}
