---
name: bac-release-engineering
description: >-
  Use when modifying Merge lane, CD production, Vercel deployment/promotion/
  rollback scripts, release freeze state (ops-state), or production history
  capture in Branch & Conquer.
license: MIT
compatibility: "Branch & Conquer (GitHub Actions, Vercel Build Output API v3)"
allowed-tools: "Read Grep Glob Bash(pnpm check)"
metadata:
  schema_version: "1.0"
  kb_layer: "agent-skill"
  owner: "oran-h"
  domain: "release-engineering"
  status: "active"
  applies_from_pr: "1"
  ssot_docs: "docs/release-process.md,docs/merge-lane.md,docs/production-history.md"
  bac_triggers_paths: ".github/workflows/cd-production.yml,.github/workflows/merge-lane.yml,.github/workflows/release-control.yml,scripts/vercel-cd.mjs,scripts/ci/freeze.mjs,scripts/verify-live.mjs,vercel.json"
  bac_triggers_surfaces: "release_and_deployment"
  bac_specialist_role: "standards_tests"
---

# Release Engineering, Merge Lane & Production CD

## Production Delivery Invariants

1. **Single Gated Path to Production:** `vercel.json` keeps `git.deploymentEnabled.main = false` so `main` deploys only through `CD production` after `Merge lane` verification and required reviewer approval on the `production` GitHub environment.
2. **Anti-Downgrade Head Protection:** Preserve `scripts/ci/freeze.mjs check-main-head` checks before building and immediately before promoting so an older queued workflow run can never overwrite a newer `main` commit.
3. **Least-Privilege Vercel REST API Flow (`scripts/vercel-cd.mjs`):**
   - Keep `VERCEL_TOKEN` compatible with Team-scoped or Project-scoped tokens by calling project/deployment REST endpoints with explicit `teamId=${VERCEL_ORG_ID}` (never rely on CLI subcommands that call `GET /v2/user`).
   - Record rollback targets from live `PROMOTED` deployments (`GET /v9/projects/{id}` and live hostname), never from `vercel list --json` which strips `readySubstate` (`PROMOTED` vs `STAGED`).
   - Restore prior production releases via `POST /v1/projects/{projectId}/rollback/{deploymentId}` rather than re-promoting an already-promoted deployment.
4. **Fail-Closed Release Freeze (`ops-state`) & Non-Blocking History (`game-history`):** Any failure at or after promotion dispatch triggers `scripts/ci/freeze.mjs freeze` on `ops-state/release-freeze.json`, halting `Merge lane` until repaired or unfrozen via `release-control.yml`. Post-promote screenshot archival (`scripts/capture-production.mjs` -> `game-history`) must stay non-blocking so capture hiccups never roll back a verified live release.

## Verification

- `pnpm check`
- Explicit maintainer (`@oran-h`) control review of any workflow, freeze, or `vercel.json` change
