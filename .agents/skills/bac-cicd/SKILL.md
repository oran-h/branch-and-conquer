---
name: bac-cicd
description: >-
  Use when modifying GitHub Actions workflows, repository control files,
  package scripts, dependency lockfiles, lint/typecheck configs, or CI gates in
  Branch & Conquer.
license: MIT
compatibility: "Branch & Conquer (GitHub Actions, Node 24, pnpm)"
allowed-tools: "Read Grep Glob Bash(pnpm check)"
metadata:
  schema_version: "1.0"
  kb_layer: "agent-skill"
  owner: "oran-h"
  domain: "cicd"
  status: "active"
  applies_from_pr: "1"
  ssot_docs: "AGENTS.md,CONTRIBUTING.md,SECURITY.md,.github/CODEOWNERS"
  bac_triggers_paths: ".github/,scripts/,package.json,pnpm-lock.yaml,pnpm-workspace.yaml,tsconfig.json,vitest.config.ts,eslint.config.js"
  bac_triggers_surfaces: "pbr_and_entity_registry"
  bac_specialist_role: "standards_tests"
---

# CI/CD, Control Files & Supply-Chain Integrity

## Non-Negotiable Invariants

1. **GitHub Actions Trust-Boundary Isolation:** Workflows triggered on `pull_request` execute untrusted fork code and must keep least-privilege `permissions: contents: read`, `persist-credentials: false`, and zero access to production or deployment secrets. Trusted `workflow_run` or `workflow_dispatch` jobs must never check out and execute untrusted PR code.
2. **Zero Workflow Script Injection:** Never interpolate untrusted event fields (`github.event.pull_request.title`, `body`, `head.ref`, issue/comment text) directly inside `run:` shell scripts; pass them via `env:` and quote properly.
3. **Full-SHA Action Pinning & Gate Preservation:** Pin third-party GitHub Actions to full 40-character commit SHAs. Never weaken or bypass required gates (`typecheck`, `lint`, `format:check`, `test`, `art:verify`, `pr-guard`, `test:production`) or break UI screenshot artifact naming.
4. **Control-File Review & Maintainer Authority:** Changes to `.github/workflows/`, `package.json`, `pnpm-lock.yaml`, `vercel.json`, publishing scripts, or repository permissions require explicit maintainer review (`@oran-h`) with clear explanations of Changes, Verification, and Authority.

## Authoring Checklist

- [ ] Keep Node 24 and the exact `packageManager` pnpm version pinned in `package.json`.
- [ ] Explain any impact on permissions, runtime budget, external dependencies, or verification coverage in the PR body.

## Verification

- `pnpm check`
