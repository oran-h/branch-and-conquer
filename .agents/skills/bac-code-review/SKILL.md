---
name: bac-code-review
description: >-
  Use when reviewing pull requests or preparing a Branch & Conquer PR for
  maintainer review. Covers cross-system impact tracing, evidence verification,
  defect vs suggestion separation, and PR hygiene.
license: MIT
compatibility: "Branch & Conquer (Node 24, pnpm, TypeScript)"
allowed-tools: "Read Grep Glob Bash(git diff:*) Bash(pnpm check)"
metadata:
  schema_version: "1.0"
  kb_layer: "agent-skill"
  owner: "oran-h"
  domain: "code-review"
  status: "active"
  applies_from_pr: "1"
  ssot_docs: "AGENTS.md,CONTRIBUTING.md,docs/collaboration.md"
  bac_triggers_paths: "packages/,apps/web/src/,.github/,scripts/,tools/"
  bac_triggers_surfaces: "cross_system_integration"
  bac_specialist_role: "unified"
---

# Code Review & Cross-System Verification

## When to Activate

- Before opening or updating a pull request in Branch & Conquer.
- When conducting a peer code review on another contributor's PR.

## High-Signal Investigation Checklist

1. **Untouched Cross-System Consumers:** Check every consumer outside the diff that touches entities, weapons, containment, observation, or persistence (`production-price.ts`, `garrisons/combat.ts`, `systems/drones.ts`, `systems/tunnels.ts`, `serialization.ts`, `saved-game.ts`, `almanac-data.ts`).
2. **State-Machine Exit Matrix:** For any new mode, gesture, timer, or UI disclosure, trace every exit path (`Escape`, hotkey switch, toggle button, `Pause`, selection change, `pointercancel`, `touchend`, scene `shutdown`).
3. **Linked Issue & Acceptance Parity:** Verify each acceptance criterion in the linked issue; use `Refs #N` for partial slices and `Closes #N` only when the full issue scope is complete.
4. **Evidence-Based Findings Only:** Cite exact file paths, line numbers, and concrete failure mechanics. Distinguish verified execution bugs from source-derived analysis findings.
5. **Harness Invariant & Scope Parity:** Cross-check simulation changes against `WorldInvariantOracle` codes (`I-01`..`I-16` in `packages/testing/src/harness/world-invariants.ts`) and map UI/feature diffs to targeted browser specs via `scripts/ci/test-scope.mjs`.

## Non-Blocking Separation

- Separate optional design or balance suggestions clearly from blocking defects; never treat subjective tuning ideas as blocking requirements unless they violate an explicit game invariant or linked issue.
- Do not promote one-off review remarks into permanent rules or skills without verified recurrence or a critical invariant violation plus maintainer approval.

## Verification

- Confirm reported checks match the current PR `HEAD` commit (`pnpm check`, `pnpm art:verify`, and relevant browser checks when UI or gameplay changed).
- Confirm zero committed secrets, `.env*` files, personal filesystem paths, build caches (`*.tsbuildinfo`), or ad-hoc screenshot dumps on the PR branch.
