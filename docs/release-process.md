# Release process

How a change reaches `https://branch-and-conquer.vercel.app/`. This replaces the
local Docker and Cloudflare publishing steps described in the legacy notes of
[maintainer-workflow.md](maintainer-workflow.md).

## Path to production

1. An approved pull request passes isolated candidate verification and merges
   into `main` through [`Merge lane`](merge-lane.md).
2. The `CD production` workflow starts on that push. Its single job uses the
   `production` GitHub environment, so it waits for the required reviewer before
   any secret is exposed. A manual run from `main` (`workflow_dispatch`,
   restricted to the maintainer) uses the same environment and approval gate.
3. After approval, the job runs `scripts/ci/freeze.mjs`, `scripts/vercel-cd.mjs`,
   and `vercel@68.4.0`:
   - **Anti-downgrade head check** (`node scripts/ci/freeze.mjs check-main-head`)
     confirms `refs/heads/main` has not already advanced past `GITHUB_SHA`
     before building and again right before promoting, preventing an older
     queued run from overwriting a newer commit on `main`.
   - **Read-only preflight** (`node scripts/vercel-cd.mjs preflight`) verifies
     `VERCEL_TOKEN`, `VERCEL_ORG_ID` (must be a `team_...` scope), and
     `VERCEL_PROJECT_ID` via Vercel's REST API before installing or building.
     It checks `project.accountId === VERCEL_ORG_ID`, confirms
     `branch-and-conquer.vercel.app` maps to a live `PROMOTED` deployment on the
     same team and project, verifies deployment listing permissions, and confirms
     no active alias job is in progress.
   - **Link & pull** runs `vercel pull --yes --environment=production` and
     `node scripts/vercel-cd.mjs verify-link` to confirm `.vercel/project.json`
     matches `VERCEL_ORG_ID` and the resolved project ID.
   - **Build & verify** creates the Build Output API v3 artifact with
     `vercel build --prod` and checks it with `scripts/vercel-output.mjs`.
   - **Staged upload** runs
     `vercel deploy --prebuilt --prod --skip-domain --yes --format=json` and
     validates (`parse-deploy`) that the new deployment is `READY`, belongs to
     the expected project and team, and remains unpromoted (`--skip-domain`).
   - **Record rollback target** (`node scripts/vercel-cd.mjs record` +
     `scripts/vercel-previous.mjs`) inspects `GET /v9/projects/{id}` and
     `GET /v13/deployments/branch-and-conquer.vercel.app` so only the currently
     live `PROMOTED` deployment is recorded, never an unpromoted `STAGED` upload
     from an earlier failed run.
   - **Promote** (`node scripts/vercel-cd.mjs promote`) promotes the staged
     deployment via `POST /v10/projects/{projectId}/promote/{deploymentId}`,
     polls `lastAliasRequest` until `succeeded`, and confirms
     `branch-and-conquer.vercel.app` resolves to the new deployment.
   - **Live check** (`node scripts/verify-live.mjs`) checks that
     `build-info.json` reports the deployed commit SHA and that the hashed
     entry script keeps the immutable cache header from `vercel.json`.
   - **Rollback on failure** (`node scripts/vercel-cd.mjs rollback`) inspects
     whether `branch-and-conquer.vercel.app` left the recorded deployment; if so,
     it restores the recorded deployment via
     `POST /v1/projects/{projectId}/rollback/{deploymentId}` and confirms the
     live alias returns to the recorded deployment.
   - **Automatic release freeze** (`node scripts/ci/freeze.mjs freeze`) runs
     whenever a failure occurs at or after promotion dispatch, writing
     `frozen: true` and `quarantinedSha` to `release-freeze.json` on `ops-state`
     so `Merge lane` halts new merges until a repair is approved or the freeze
     is lifted via `release-control.yml` (see [merge-lane.md](merge-lane.md)).

## Token scope and Vercel CLI notes

- **Least-privilege tokens work.** `VERCEL_TOKEN` may be **Team-scoped** or
  **Project-scoped** (recommended over Full Account). Promote and rollback run
  directly against Vercel's project/deployment REST API endpoints with explicit
  `teamId=${VERCEL_ORG_ID}`, avoiding `vercel@68.4.0 promote` and
  `vercel@68.4.0 rollback`, both of which call `GET /v2/user` (`404 User not
found.` for Team- and Project-scoped tokens) and ignore `VERCEL_ORG_ID` when
  `--scope` is omitted.
- **Why `vercel list --json` is not used for rollback targeting.** Vercel CLI's
  `list --json` output strips `readySubstate` (`PROMOTED` vs `STAGED`), so a
  previously failed `--skip-domain` upload would look indistinguishable from the
  live deployment. Recording from project targets/aliases and the live hostname
  avoids rolling back to an unpromoted build.
- **Why rollback calls `/rollback/` instead of `/promote/`.** Vercel forbids
  re-promoting a deployment that was already promoted in the past; restoring a
  previous production deployment requires Vercel's rollback endpoint.

## What prevents other routes to production

- **Vercel Git deployments are off for `main`.** `git.deploymentEnabled` in
  [`vercel.json`](../vercel.json) is `{ "main": false }`. Other branches keep their
  automatic Preview deployments. The setting is read from the pushed commit, and
  `vercel.json` is a control file: the PR guard flags changes to it and
  `CODEOWNERS` requires the maintainer's review.
- **No approval, no secrets.** The Vercel token and IDs exist only as secrets of
  the `production` environment, which accepts only the `main` branch. A pull
  request workflow cannot read them, and `CI` runs with `contents: read` only.
- **Required reviewer.** The `production` environment enforces a required
  reviewer without admin bypass before exposing production credentials.
- **Dashboard actions** such as Instant Rollback or Promote need the
  maintainer's Vercel login.

## Limits and free-tier boundaries

- **Zero-cost plans.** The deployment pipeline uses GitHub Free (public
  repository Actions) and Vercel Hobby (`$0`, 100 deployments per day, 100 builds
  per hour, Instant Rollback 1 step back).
- **One-step rollback & post-rollback state.** Vercel Hobby Instant Rollback
  restores only the immediately previous production deployment. After a
  rollback, Vercel pauses automatic production domain assignment until a newer
  deployment is promoted; promoting the next approved release restores normal
  state. For older revisions, revert the commit on `main` and approve the new
  release.
- **Release freeze (`ops-state`).** Post-promote failures automatically freeze
  `release-freeze.json` on `ops-state` (and missing/invalid freeze state fails
  closed in `Merge lane`). Use `Release control` (`release-control.yml`) to
  `freeze`, `allow-repair` (for one exact PR and head SHA), or `unfreeze`; see
  [merge-lane.md](merge-lane.md).
- **Production history (`game-history`).** After a release is promoted and live
  verification succeeds, `CD production` captures a `1920×1080` production
  screenshot (`scripts/capture-production.mjs`) and publishes it to the
  protected `game-history` branch (`scripts/publish-game-history.mjs`). This
  archive step is non-blocking so a transient capture failure never rolls back
  or freezes an already-verified live release.
