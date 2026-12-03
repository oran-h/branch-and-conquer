# Release process

How a change reaches `https://branch-and-conquer.vercel.app/`. This replaces the
local Docker and Cloudflare publishing steps described in the legacy notes of
[maintainer-workflow.md](maintainer-workflow.md).

## Path to production

1. A pull request merges into `main`. Only the maintainer merges; `CODEOWNERS`
   requires `@oran-h` for every file.
2. The `CD production` workflow starts on that push. Its single job uses the
   `production` GitHub environment, so it waits for the required reviewer before
   any secret is available. A manual run from `main` (`workflow_dispatch`) uses
   the same environment and the same approval.
3. After approval, the job:
   - builds the Build Output API v3 artifact with `vercel build --prod` and checks
     it with `scripts/vercel-output.mjs`;
   - uploads it with `vercel deploy --prebuilt --prod --skip-domain`, which creates
     a deployment but leaves the production domain on the current one;
   - records the deployment that is live now (`scripts/vercel-previous.mjs`) and
     stops if there is none;
   - promotes the new deployment with `vercel promote`;
   - checks the live site with `scripts/verify-live.mjs`: `build-info.json` must
     report this commit and the hashed script must keep the immutable cache header;
   - if that check fails, promotes the recorded deployment back.

## What prevents other routes to production

- **Vercel Git deployments are off for `main`.** `git.deploymentEnabled` in
  [`vercel.json`](../vercel.json) is `{ "main": false }`. Other branches keep their
  automatic Preview deployments. The setting is read from the pushed commit, and
  `vercel.json` is a control file: the PR guard flags changes to it and
  `CODEOWNERS` requires the maintainer's review.
- **No approval, no secrets.** The Vercel token and IDs exist only as secrets of the
  `production` environment, which accepts only the `main` branch. A pull request
  workflow cannot read them.
- **Required reviewer.** The `production` environment must list the maintainer as a
  required reviewer. Check it with
  `gh api repos/oran-h/branch-and-conquer/environments/production` and look for a
  `required_reviewers` rule. Without it the workflow runs on every push to `main`.
- **Dashboard actions** such as Instant Rollback or Promote need the maintainer's
  Vercel login.

## Limits

- Rollback restores one step back. For anything older, revert the commit on `main`
  and approve the new release.
- There is no release freeze yet. The planned `ops-state` branch would block new
  releases after a failed rollback; until it exists the maintainer decides.
- The Vercel Hobby plan allows 100 deployments per day and 100 builds per hour.
  Each release creates one deployment, and each pushed pull request branch
  creates a Preview deployment.
- Game History capture is not part of this workflow yet.
