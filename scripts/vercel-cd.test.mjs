import assert from "node:assert/strict";
import { test } from "node:test";
import {
  isMainGitDeploymentDisabled,
  resolveApiOrigin,
  runParseDeploy,
  runPreflight,
  runPromote,
  runRecord,
  runRollback,
  validateContext,
  verifyLinkedProject,
} from "./vercel-cd.mjs";

const TOKEN = "vcp_test_token_12345";
const ORG_ID = "team_cortex123";
const PROJECT_ID = "prj_bac123";
const HOST = "branch-and-conquer.vercel.app";
const STAGED_HOST = "branch-and-conquer-staged.vercel.app";
const LIVE_HOST = "branch-and-conquer-live.vercel.app";
const secure = (host) => `https://${host}`;

function baseCtx(overrides = {}) {
  return {
    token: TOKEN,
    orgId: ORG_ID,
    projectId: PROJECT_ID,
    resolvedProjectId: PROJECT_ID,
    productionHost: HOST,
    projectPrefix: "branch-and-conquer-",
    apiOrigin: resolveApiOrigin(null),
    ...overrides,
  };
}

function makeProject(overrides = {}) {
  return {
    id: PROJECT_ID,
    name: "branch-and-conquer",
    accountId: ORG_ID,
    rollingRelease: null,
    lastAliasRequest: null,
    targets: {
      production: {
        id: "dpl_live",
        url: LIVE_HOST,
        readyState: "READY",
        readySubstate: "PROMOTED",
      },
    },
    alias: [
      {
        domain: HOST,
        environment: "production",
        target: "PRODUCTION",
        deployment: {
          id: "dpl_live",
          url: LIVE_HOST,
          readyState: "READY",
          readySubstate: "PROMOTED",
        },
      },
    ],
    ...overrides,
  };
}

function makeDeployment(id, url, overrides = {}) {
  return {
    id,
    url,
    projectId: PROJECT_ID,
    ownerId: ORG_ID,
    team: { id: ORG_ID },
    target: "production",
    readyState: "READY",
    readySubstate: "PROMOTED",
    ...overrides,
  };
}

function mockFetchFrom(routes) {
  const calls = [];
  const fetchImpl = async (rawUrl, init = {}) => {
    const url = new URL(rawUrl);
    calls.push({
      method: init.method ?? "GET",
      path: url.pathname,
      search: url.searchParams.toString(),
      auth: init.headers?.Authorization,
      body: init.body,
    });
    const key = `${init.method ?? "GET"} ${url.pathname}`;
    const handler = routes[key];
    if (!handler) {
      return new Response(
        JSON.stringify({ error: { code: "not_found", message: key } }),
        { status: 404 },
      );
    }
    const res =
      typeof handler === "function" ? await handler(url, init) : handler;
    return new Response(
      res.body === undefined ? "" : JSON.stringify(res.body),
      { status: res.status ?? 200 },
    );
  };
  return { fetchImpl, calls };
}

test("validateContext enforces team scope and rejects personal org or disallowed API origin", () => {
  assert.throws(
    () =>
      validateContext({
        VERCEL_TOKEN: TOKEN,
        VERCEL_ORG_ID: "user_personal123",
        VERCEL_PROJECT_ID: PROJECT_ID,
      }),
    /team scope/,
  );
  assert.throws(
    () =>
      validateContext({
        VERCEL_TOKEN: TOKEN,
        VERCEL_ORG_ID: ORG_ID,
        VERCEL_PROJECT_ID: PROJECT_ID,
        VERCEL_API_ORIGIN: "https://evil.example",
      }),
    /Disallowed VERCEL_API_ORIGIN/,
  );
  const valid = validateContext({
    VERCEL_TOKEN: TOKEN,
    VERCEL_ORG_ID: ORG_ID,
    VERCEL_PROJECT_ID: "branch-and-conquer",
  });
  assert.equal(valid.orgId, ORG_ID);
  assert.equal(valid.productionHost, HOST);
});

test("preflight succeeds read-only for both team-scoped and project-scoped tokens without touching /v2/user", async () => {
  for (const teamStatus of [200, 403]) {
    const { fetchImpl, calls } = mockFetchFrom({
      [`GET /v9/projects/${PROJECT_ID}`]: { body: makeProject() },
      [`GET /v13/deployments/${HOST}`]: {
        body: makeDeployment("dpl_live", LIVE_HOST),
      },
      "GET /v7/deployments": {
        body: { deployments: [makeDeployment("dpl_live", LIVE_HOST)] },
      },
      [`GET /teams/${ORG_ID}`]:
        teamStatus === 200
          ? { status: 200, body: { id: ORG_ID, slug: "cortexs-projects" } }
          : {
              status: 403,
              body: { error: { code: "team_unauthorized", message: "scoped" } },
            },
    });
    const result = await runPreflight(baseCtx(), {
      fetchImpl,
      sleep: async () => {},
      vercelJson: { git: { deploymentEnabled: false } },
      log: () => {},
    });
    assert.equal(result.resolvedProjectId, PROJECT_ID);
    assert.equal(result.liveDeployment.id, "dpl_live");
    assert.ok(
      calls.every(
        (call) => call.method === "GET" && !call.path.includes("/user"),
      ),
    );
    assert.ok(
      calls
        .filter((call) => !call.path.startsWith("/teams/"))
        .every(
          (call) => new URLSearchParams(call.search).get("teamId") === ORG_ID,
        ),
    );
  }
});

test("preflight fails closed when org/project mismatch or active alias job exists", async () => {
  const { fetchImpl } = mockFetchFrom({
    [`GET /v9/projects/${PROJECT_ID}`]: {
      body: makeProject({ accountId: "team_other" }),
    },
  });
  await assert.rejects(
    () => runPreflight(baseCtx(), { fetchImpl, sleep: async () => {} }),
    /belongs to team_other/,
  );

  const busy = mockFetchFrom({
    [`GET /v9/projects/${PROJECT_ID}`]: {
      body: makeProject({
        lastAliasRequest: {
          type: "promote",
          jobStatus: "in-progress",
          toDeploymentId: "dpl_other",
          requestedAt: 100_000,
        },
      }),
    },
  });
  await assert.rejects(
    () =>
      runPreflight(baseCtx(), {
        fetchImpl: busy.fetchImpl,
        sleep: async () => {},
        now: () => 105_000,
      }),
    /active promote job/,
  );
});

test("verifyLinkedProject rejects drifted .vercel/project.json metadata", () => {
  assert.deepEqual(
    verifyLinkedProject(baseCtx(), { orgId: ORG_ID, projectId: PROJECT_ID }),
    { orgId: ORG_ID, projectId: PROJECT_ID },
  );
  assert.throws(
    () =>
      verifyLinkedProject(baseCtx(), {
        orgId: "user_wrong",
        projectId: PROJECT_ID,
      }),
    /does not match VERCEL_ORG_ID/,
  );
});

test("parse-deploy verifies staged upload stayed unpromoted and matches org/project", async () => {
  const { fetchImpl } = mockFetchFrom({
    "GET /v13/deployments/dpl_staged": {
      body: makeDeployment("dpl_staged", STAGED_HOST, {
        readySubstate: "STAGED",
      }),
    },
    [`GET /v13/deployments/${HOST}`]: {
      body: makeDeployment("dpl_live", LIVE_HOST, {
        readySubstate: "PROMOTED",
      }),
    },
  });
  const parsed = await runParseDeploy(
    baseCtx(),
    JSON.stringify({
      id: "dpl_staged",
      url: secure(STAGED_HOST),
      readyState: "READY",
      target: "production",
    }),
    { fetchImpl, sleep: async () => {} },
  );
  assert.deepEqual(parsed, {
    stagedId: "dpl_staged",
    stagedUrl: secure(STAGED_HOST),
  });
});

test("record selects only the live PROMOTED deployment and rejects unpromoted STAGED uploads", async () => {
  const { fetchImpl } = mockFetchFrom({
    [`GET /v9/projects/${PROJECT_ID}`]: { body: makeProject() },
    [`GET /v13/deployments/${HOST}`]: {
      body: makeDeployment("dpl_live", LIVE_HOST, {
        readySubstate: "PROMOTED",
      }),
    },
  });
  const recorded = await runRecord(
    baseCtx(),
    { stagedId: "dpl_staged", stagedUrl: secure(STAGED_HOST) },
    { fetchImpl, sleep: async () => {} },
  );
  assert.deepEqual(recorded, {
    previousId: "dpl_live",
    previousUrl: secure(LIVE_HOST),
  });
});

test("promote posts to /v10/projects/.../promote, polls lastAliasRequest, and confirms live domain", async () => {
  let polls = 0;
  let dispatched = false;
  const { fetchImpl, calls } = mockFetchFrom({
    [`POST /v10/projects/${PROJECT_ID}/promote/dpl_staged`]: {
      status: 201,
      body: {},
    },
    [`GET /v9/projects/${PROJECT_ID}`]: () => {
      polls += 1;
      return {
        body: makeProject({
          lastAliasRequest: {
            type: "promote",
            toDeploymentId: "dpl_staged",
            jobStatus: polls >= 2 ? "succeeded" : "in-progress",
            requestedAt: 50_000,
          },
        }),
      };
    },
    [`GET /v13/deployments/${HOST}`]: {
      body: makeDeployment("dpl_staged", STAGED_HOST, {
        readySubstate: "PROMOTED",
      }),
    },
  });
  const res = await runPromote(
    baseCtx(),
    {
      stagedId: "dpl_staged",
      pollIntervalMs: 1,
      onPromoteDispatch: () => {
        dispatched = true;
      },
    },
    { fetchImpl, sleep: async () => {}, now: () => 51_000 },
  );
  assert.equal(dispatched, true);
  assert.equal(res.promotedId, "dpl_staged");
  assert.equal(calls[0].method, "POST");
  assert.equal(calls[0].path, `/v10/projects/${PROJECT_ID}/promote/dpl_staged`);
});

test("rollback is a safe no-op when live domain never left previousId, and uses POST /v1/.../rollback when it did", async () => {
  const unchanged = mockFetchFrom({
    [`GET /v9/projects/${PROJECT_ID}`]: { body: makeProject() },
    [`GET /v13/deployments/${HOST}`]: {
      body: makeDeployment("dpl_live", LIVE_HOST, {
        readySubstate: "PROMOTED",
      }),
    },
  });
  const noop = await runRollback(
    baseCtx(),
    { previousId: "dpl_live", stagedId: "dpl_staged" },
    { fetchImpl: unchanged.fetchImpl, sleep: async () => {}, log: () => {} },
  );
  assert.deepEqual(noop, { rolledBack: false, liveId: "dpl_live" });
  assert.ok(unchanged.calls.every((call) => call.method === "GET"));

  let hostReads = 0;
  let rollbackPolls = 0;
  const changed = mockFetchFrom({
    [`GET /v9/projects/${PROJECT_ID}`]: () => {
      rollbackPolls += 1;
      if (rollbackPolls === 1) {
        return {
          body: makeProject({
            targets: {
              production: {
                id: "dpl_staged",
                url: STAGED_HOST,
                readyState: "READY",
                readySubstate: "PROMOTED",
              },
            },
          }),
        };
      }
      return {
        body: makeProject({
          lastAliasRequest: {
            type: "rollback",
            toDeploymentId: "dpl_live",
            jobStatus: "succeeded",
            requestedAt: 70_000,
          },
        }),
      };
    },
    [`GET /v13/deployments/${HOST}`]: () => {
      hostReads += 1;
      return {
        body:
          hostReads === 1
            ? makeDeployment("dpl_staged", STAGED_HOST)
            : makeDeployment("dpl_live", LIVE_HOST),
      };
    },
    [`POST /v1/projects/${PROJECT_ID}/rollback/dpl_live`]: {
      status: 201,
      body: {},
    },
  });

  const restored = await runRollback(
    baseCtx(),
    {
      previousId: "dpl_live",
      stagedId: "dpl_staged",
      description: "Live check failed",
    },
    {
      fetchImpl: changed.fetchImpl,
      sleep: async () => {},
      now: () => 71_000,
      log: () => {},
    },
  );
  assert.deepEqual(restored, { rolledBack: true, liveId: "dpl_live" });
  const postCall = changed.calls.find((call) => call.method === "POST");
  assert.equal(postCall?.path, `/v1/projects/${PROJECT_ID}/rollback/dpl_live`);
  assert.equal(new URLSearchParams(postCall?.search).get("teamId"), ORG_ID);
});

test("parse-deploy rejects a deployment that was unexpectedly promoted during upload", async () => {
  const { fetchImpl } = mockFetchFrom({
    "GET /v13/deployments/dpl_staged": {
      body: makeDeployment("dpl_staged", STAGED_HOST, {
        readySubstate: "PROMOTED",
      }),
    },
    [`GET /v13/deployments/${HOST}`]: {
      body: makeDeployment("dpl_live", LIVE_HOST, {
        readySubstate: "PROMOTED",
      }),
    },
  });
  await assert.rejects(
    () =>
      runParseDeploy(
        baseCtx(),
        JSON.stringify({
          id: "dpl_staged",
          url: secure(STAGED_HOST),
          readyState: "READY",
          target: "production",
        }),
        { fetchImpl, sleep: async () => {} },
      ),
    /already promoted/,
  );
});

test("promote surfaces failed jobStatus and never retries non-idempotent POST", async () => {
  let postAttempts = 0;
  const failingPost = mockFetchFrom({
    [`POST /v10/projects/${PROJECT_ID}/promote/dpl_staged`]: () => {
      postAttempts += 1;
      return { status: 500, body: { error: { message: "boom" } } };
    },
  });
  await assert.rejects(
    () =>
      runPromote(
        baseCtx(),
        { stagedId: "dpl_staged" },
        { fetchImpl: failingPost.fetchImpl, sleep: async () => {} },
      ),
    /HTTP 500/,
  );
  assert.equal(postAttempts, 1);

  const failedJob = mockFetchFrom({
    [`POST /v10/projects/${PROJECT_ID}/promote/dpl_staged`]: {
      status: 201,
      body: {},
    },
    [`GET /v9/projects/${PROJECT_ID}`]: {
      body: makeProject({
        lastAliasRequest: {
          type: "promote",
          toDeploymentId: "dpl_staged",
          jobStatus: "failed",
          requestedAt: 50_000,
        },
      }),
    },
  });
  await assert.rejects(
    () =>
      runPromote(
        baseCtx(),
        { stagedId: "dpl_staged", pollIntervalMs: 1 },
        {
          fetchImpl: failedJob.fetchImpl,
          sleep: async () => {},
          now: () => 51_000,
        },
      ),
    /promote job failed/,
  );
});

test("rollback waits for an in-progress promote before deciding whether to roll back", async () => {
  let getCalls = 0;
  const { fetchImpl, calls } = mockFetchFrom({
    [`GET /v9/projects/${PROJECT_ID}`]: () => {
      getCalls += 1;
      if (getCalls === 1) {
        return {
          body: makeProject({
            lastAliasRequest: {
              type: "promote",
              toDeploymentId: "dpl_staged",
              jobStatus: "in-progress",
              requestedAt: 90_000,
            },
          }),
        };
      }
      return {
        body: makeProject({
          lastAliasRequest: {
            type: "promote",
            toDeploymentId: "dpl_staged",
            jobStatus: "failed",
            requestedAt: 90_000,
          },
        }),
      };
    },
    [`GET /v13/deployments/${HOST}`]: {
      body: makeDeployment("dpl_live", LIVE_HOST, {
        readySubstate: "PROMOTED",
      }),
    },
  });
  const res = await runRollback(
    baseCtx(),
    { previousId: "dpl_live", stagedId: "dpl_staged", pollIntervalMs: 1 },
    { fetchImpl, sleep: async () => {}, now: () => 91_000, log: () => {} },
  );
  assert.deepEqual(res, { rolledBack: false, liveId: "dpl_live" });
  assert.ok(calls.every((call) => call.method === "GET"));
});

test("isMainGitDeploymentDisabled accepts boolean false and main:false, rejecting enabled configs", () => {
  assert.equal(
    isMainGitDeploymentDisabled({ git: { deploymentEnabled: false } }),
    true,
  );
  assert.equal(
    isMainGitDeploymentDisabled({
      git: { deploymentEnabled: { main: false } },
    }),
    true,
  );
  assert.equal(
    isMainGitDeploymentDisabled({ git: { deploymentEnabled: true } }),
    false,
  );
  assert.equal(
    isMainGitDeploymentDisabled({ git: { deploymentEnabled: {} } }),
    false,
  );
  assert.equal(isMainGitDeploymentDisabled({}), false);
});
