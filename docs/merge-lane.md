# Merge lane and release freeze

How pull requests are verified against live `main` and merged sequentially without requiring contributors to continually rebase onto moving `main`.

## Sequential merge flow

[`.github/workflows/merge-lane.yml`](../.github/workflows/merge-lane.yml) processes approved pull requests one at a time in pull-request creation order so updating a branch never pushes a contribution to the back of the queue:

1. **`plan`** — Inspects open, non-draft pull requests targeting `main` against the current `main` commit and release-freeze state, checks maintainer approval on the exact head commit, confirms `CI`, `guard`, and review-thread resolution, and selects the oldest eligible candidate.
2. **`verify`** — Fetches the candidate merge commit against live `main` in an isolated unprivileged job with `permissions: {}` and no tokens or secrets, then runs the full `scripts/maintainer/policy.mjs` verification suite (`pnpm check`, script unit tests, `pnpm test:production`, and `pnpm test:match` when required by changed paths) and confirms the working tree stays clean.
3. **`land`** — Re-checks `main`, freeze state, approval, required checks, and expected commit/tree hashes before recording `merge-gate`, squash-merging the pull request, and confirming the landed tree on `main`.

If candidate verification or landing fails against the current `main`, the workflow records a single summary comment on the pull request and skips retrying the same `(head, base)` pair until a new commit is pushed or `main` advances.

## Maintainer approval and control files

- **Contributor pull requests** require maintainer approval on the current head commit with all review threads resolved and no active change requests on that head. Pushing new commits invalidates earlier approval.
- **Control-file changes** (`.github/`, `scripts/maintainer/`, `scripts/ci/`, manifests, lockfiles, and build/test configs) start with `guard` in `pending` and transition to `success` once maintainer approval is verified for that exact head commit (including via [`.github/workflows/owner-approve.yml`](../.github/workflows/owner-approve.yml) for maintainer-authored pull requests).
- **Suspicious findings** flagged by `scripts/maintainer/suspicious.mjs` and empty file diffs always fail `guard`.

## Release freeze

`release-freeze.json` on `ops-state` gates whether new pull requests may land:

- Missing or invalid freeze state fails closed and pauses merges.
- If a production deployment fails at or after promotion in `CD production`, the lane freezes automatically until inspected.
- Maintainers manage `freeze`, `allow-repair` (for a single approved repair pull request and head SHA), and `unfreeze` through [`.github/workflows/release-control.yml`](../.github/workflows/release-control.yml).
