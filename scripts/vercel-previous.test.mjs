import assert from "node:assert/strict";
import { test } from "node:test";
import { resolveLiveProductionDeployment } from "./vercel-previous.mjs";

const ORG_ID = "team_cortex123";
const PROJECT_ID = "prj_bac123";
const HOST = "branch-and-conquer.vercel.app";

const STAGED_HOST = "branch-and-conquer-staged.vercel.app";
const LIVE_HOST = "branch-and-conquer-live.vercel.app";
const secure = (host) => `https://${host}`;

const makeProject = (overrides = {}) => ({
  id: PROJECT_ID,
  name: "branch-and-conquer",
  accountId: ORG_ID,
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
});

const makeLiveDeployment = (overrides = {}) => ({
  id: "dpl_live",
  url: LIVE_HOST,
  projectId: PROJECT_ID,
  ownerId: ORG_ID,
  team: { id: ORG_ID },
  target: "production",
  readyState: "READY",
  readySubstate: "PROMOTED",
  ...overrides,
});

test("resolves the verified PROMOTED live deployment when all sources agree", () => {
  assert.deepEqual(
    resolveLiveProductionDeployment({
      project: makeProject(),
      liveDeployment: makeLiveDeployment(),
      stagedId: "dpl_staged",
      stagedUrl: secure(STAGED_HOST),
      expectedOrgId: ORG_ID,
      expectedProjectId: PROJECT_ID,
    }),
    {
      id: "dpl_live",
      url: secure(LIVE_HOST),
    },
  );
});

test("resolves using project targets when liveDeployment omits team/project details", () => {
  assert.deepEqual(
    resolveLiveProductionDeployment({
      project: makeProject({ alias: [] }),
      liveDeployment: {
        id: "dpl_live",
        url: secure(LIVE_HOST),
        readyState: "READY",
        readySubstate: "PROMOTED",
      },
      expectedOrgId: ORG_ID,
      expectedProjectId: "branch-and-conquer",
    }),
    {
      id: "dpl_live",
      url: secure(LIVE_HOST),
    },
  );
});

test("rejects an unpromoted STAGED deployment so failed uploads are never picked", () => {
  assert.throws(
    () =>
      resolveLiveProductionDeployment({
        project: makeProject({
          targets: {
            production: {
              id: "dpl_staged_old",
              url: "branch-and-conquer-7du4genh6.vercel.app",
              readyState: "READY",
              readySubstate: "STAGED",
            },
          },
          alias: [],
        }),
        expectedOrgId: ORG_ID,
        expectedProjectId: PROJECT_ID,
      }),
    /STAGED/,
  );
});

test("fails closed when organization, project, or deployment ownership mismatches", () => {
  assert.throws(
    () =>
      resolveLiveProductionDeployment({
        project: makeProject({ accountId: "user_old123" }),
        expectedOrgId: ORG_ID,
      }),
    /belongs to user_old123/,
  );
  assert.throws(
    () =>
      resolveLiveProductionDeployment({
        project: makeProject(),
        expectedProjectId: "prj_other",
      }),
    /does not match expected prj_other/,
  );
  assert.throws(
    () =>
      resolveLiveProductionDeployment({
        project: makeProject(),
        liveDeployment: makeLiveDeployment({ projectId: "prj_other" }),
      }),
    /belongs to project prj_other/,
  );
  assert.throws(
    () =>
      resolveLiveProductionDeployment({
        project: makeProject(),
        liveDeployment: makeLiveDeployment({
          url: "other-project-live.vercel.app",
        }),
      }),
    /expected project prefix/,
  );
});

test("fails closed when project targets and live domain lookup disagree", () => {
  assert.throws(
    () =>
      resolveLiveProductionDeployment({
        project: makeProject(),
        liveDeployment: makeLiveDeployment({ id: "dpl_different" }),
      }),
    /mismatch/,
  );
});

test("refuses to record the newly staged deployment as the rollback target", () => {
  assert.throws(
    () =>
      resolveLiveProductionDeployment({
        project: makeProject(),
        liveDeployment: makeLiveDeployment(),
        stagedId: "dpl_live",
      }),
    /matches staged deployment/,
  );
  assert.throws(
    () =>
      resolveLiveProductionDeployment({
        project: makeProject(),
        liveDeployment: makeLiveDeployment(),
        stagedUrl: "branch-and-conquer-live.vercel.app",
      }),
    /matches staged deployment URL/,
  );
});

test("fails closed when no live production deployment exists", () => {
  assert.throws(
    () =>
      resolveLiveProductionDeployment({
        project: makeProject({ targets: {}, alias: [] }),
        liveDeployment: null,
      }),
    /refusing to promote/,
  );
});
