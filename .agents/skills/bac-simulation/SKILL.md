---
name: bac-simulation
description: >-
  Use when modifying authoritative simulation state, fixed-tick systems,
  commands, off-surface containers (tunnels, repair bays, garrisons,
  transports), or save/restore snapshots in Branch & Conquer.
license: MIT
compatibility: "Branch & Conquer (Node 24, TypeScript, Vitest)"
allowed-tools: "Read Grep Glob Bash(pnpm test:sim) Bash(pnpm check)"
metadata:
  schema_version: "1.0"
  kb_layer: "agent-skill"
  owner: "oran-h"
  domain: "simulation"
  status: "active"
  applies_from_pr: "1"
  ssot_docs: "AGENTS.md,docs/architecture.md,docs/decisions/002-module-boundaries.md,docs/decisions/005-shared-tunnel-combat.md"
  bac_triggers_paths: "packages/shared/,packages/simulation/,apps/web/src/saved-game.ts,apps/web/src/save-checkpoint.ts,apps/web/src/recovery/,apps/web/src/replay/"
  bac_triggers_surfaces: "entity_containment,status_effects_and_immobilization,save_restore_and_compatibility"
  bac_specialist_role: "simulation"
---

# Simulation Determinism, Containers & Persistence

## Non-Negotiable Invariants

1. **Strict Determinism & Engine Isolation:** Keep `packages/shared`, `packages/content`, and `packages/simulation` independent of Phaser and browser APIs. Never use `Math.random()`, `Date.now()`, `performance.now()`, `crypto`, `Intl`, timers, or unstable `.sort()` without a deterministic tie-breaker (`id`). Use integer fixed-point coordinates (`1000` units per tile) and deterministic `step()` phase ordering.
2. **Both-Boundary Command Enforcement:** Enforce ownership, credit affordability, capacity, cooldowns, and immobilized/stored states (`frozen`, `pinned`, `tunnel`, `repairBay`) at both `validateCommand`/`applyCommand` and `step()` execution time.
3. **Off-Surface Container Parity:** Units moved out of `state.entities` into containers (`repairBay`, `passengers`, `garrison`, `tunnel`, `cableCar`) must:
   - Still count in progressive pricing (`packages/simulation/src/production-price.ts`) and population accounting where required.
   - Tick or clear temporary status effects (`ironCurtain`, `frozen`, burn) consistently so containment never grants immortality or permanent locks.
   - Verify connected walkable egress tiles (never teleport across walls or cliffs) and evacuate or preserve occupants cleanly on capture or destruction.
4. **Save/Restore & Behavior Versioning:** Serialize and bounded-validate every new `GameState`/`Entity` field in `packages/simulation/src/serialization.ts`. Keep placement predicates synchronized with `restore()` predicates so valid existing saves never crash. Bump `SAVE_BEHAVIOR_VERSION` in `apps/web/src/saved-game.ts` only when an intentional deterministic trajectory change does not alter `rulesFingerprint()`.

## WorldInvariantOracle Contract Codes (`packages/testing/src/harness/world-invariants.ts`)

- `I-01`..`I-03`: Non-negative integer credits/counters, monotonic non-salvage crystal depletion, escalating Harvester pricing (`surface + queue + repairBay`), and producer queue bounds.
- `I-04`..`I-05` & `I-12`: Integer world bounds, legal surface/naval footing (`canStand`), and exact `SpatialIndex` parity mid-tick and post-tick.
- `I-06`..`I-08` & `I-10`: Shield-before-health and Iron Curtain invulnerability, restricted attack target legality (`canTarget` / `orderTargetCheck`), building construction, and objective progress bounds.
- `I-13`..`I-16`: Fog-of-War Non-Interference (`assertFogOfWarNonInterference`), post-outcome immutability, AI single-tick legal cumulative budget (`auditOpponentTick`), off-surface container exclusivity, and `restore(serialize(state))` hash parity.

## Authoring Checklist

- [ ] New simulation rules have deterministic headless tests covering both owners (`0` and `1`) and negative rejection controls.
- [ ] Snapshot round-trip (`serialize` -> `restore` -> `step`) produces identical `hashState()` trajectories.
- [ ] Cross-system interactions with tunnels, garrisons, transports, and Base Blast are explicitly verified.

## Verification

- `pnpm test:sim`
- `pnpm check`
