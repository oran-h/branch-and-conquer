---
name: bac-performance
description: >-
  Use when optimizing or modifying simulation tick loops, spatial queries,
  pathfinding, Phaser rendering, MatchLoop budgets, recovery checkpoints, or
  benchmark workloads in Branch & Conquer.
license: MIT
compatibility: "Branch & Conquer (Node 24, TypeScript, Vitest, Playwright)"
allowed-tools: "Read Grep Glob Bash(pnpm benchmark) Bash(pnpm check)"
metadata:
  schema_version: "1.0"
  kb_layer: "agent-skill"
  owner: "oran-h"
  domain: "performance"
  status: "active"
  applies_from_pr: "1"
  ssot_docs: "AGENTS.md,docs/testing.md,docs/architecture.md"
  bac_triggers_paths: "packages/simulation/src/step.ts,packages/simulation/src/spatial-index.ts,packages/simulation/src/pathfinding.ts,apps/web/src/rendering/,apps/web/src/game/MatchLoop.ts,apps/web/src/recovery/"
  bac_triggers_surfaces: "pathfinding_and_harvesting,entity_containment"
  bac_specialist_role: "simulation"
---

# Simulation Hot-Path, Rendering & Memory Performance

## Non-Negotiable Invariants

1. **O(1) Early Exits in `step.ts`:** Feature tick systems (pontoons, tunnels, repair depots, strategic objectives, weather) must short-circuit in `O(1)` when zero relevant structures or active effects exist, instead of scanning entities or map tiles 20 times per second.
2. **Avoid Accidental O(N^2) or Per-Tick Full-Map Scans:** Avoid nested `state.entities.filter`/`find` scans inside per-entity update loops when `packages/simulation/src/spatial-index.ts` can answer the query; avoid `width * height` grid scans inside `step()`.
3. **Listener, Timer & Texture Lifecycle Hygiene:** Every DOM/Phaser listener (`keydown`, `pointerup`, `resize`, `transitionend`), timer, and dynamic canvas/texture created in `apps/web` must be disposed cleanly on scene `shutdown`/`destroy` so repeated match restarts never leak memory or handlers.
4. **Before/After Measurement Discipline:** Any performance claim must include comparable before/after measurements on the same workload (`pnpm benchmark`, `pnpm benchmark:paths`, `pnpm benchmark:group-move`, or `playwright.production-performance.config.ts` with its strict `800ms` cold first-selection threshold).

## Complementary Built-In Diagnostics

- For browser heap leaks or frame stalls during manual profiling, pair this workflow with Chrome DevTools memory snapshot and LCP profiling tools.

## Verification

- `pnpm benchmark`
- `pnpm exec playwright test --config playwright.production-performance.config.ts` (for UI/selection latency changes)
- `pnpm check`
