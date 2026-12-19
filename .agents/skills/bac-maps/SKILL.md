---
name: bac-maps
description: >-
  Use when authoring or updating battlefields, procedural map generation,
  topography, ramps, water bodies, pontoons, or pathfinding navigation in
  Branch & Conquer.
license: MIT
compatibility: "Branch & Conquer (Node 24, TypeScript, Vitest)"
allowed-tools: "Read Grep Glob Bash(pnpm test:sim) Bash(pnpm check)"
metadata:
  schema_version: "1.0"
  kb_layer: "agent-skill"
  owner: "oran-h"
  domain: "maps"
  status: "active"
  applies_from_pr: "1"
  ssot_docs: "AGENTS.md,docs/architecture.md,docs/naval-fleet.md,docs/naval-landings.md"
  bac_triggers_paths: "packages/content/src/maps/,packages/simulation/src/topography.ts,packages/simulation/src/pathfinding.ts,packages/simulation/src/systems/pontoons,packages/simulation/src/buildings/water-body.ts"
  bac_triggers_surfaces: "pathfinding_and_harvesting,save_restore_and_compatibility"
  bac_specialist_role: "simulation"
---

# Maps, Terrain, Topography & Navigation

## Non-Negotiable Invariants

1. **Map Bounds & Diagonal Corner-Cutting:** Every tile lookup, stuck-recovery nudge, and path step must stay within `[0, width - 1] x [0, height - 1]` and forbid diagonal corner-cutting between two orthogonally blocked tiles.
2. **Connected Walkability vs Standability:** Egress, deposit approach (`harvest-target.ts`), and ground transport unloading must verify a connected walkable path following elevation and ramp rules—never assume a nearby standable tile behind a wall, cliff, or enclosed rock ring is reachable.
3. **Placement & Restore Predicate Parity:** Terrain legality helpers (`isLegalBank`, `trenchSiteCheck`, `TERRAIN_RAMP`, water-body checks) must stay identical between live placement validation, `restore()` in `packages/simulation/src/serialization.ts`, and terrain verification in `apps/web/src/saved-game.ts`.
4. **Procedural Determinism & Fairness:** Handcrafted maps and `packages/content/src/maps/random-map.ts` must rely exclusively on deterministic seeded generation, guarantee reachable crystal deposits and base connectivity for both sides, and register cleanly in `BATTLEFIELDS` and `rulesFingerprint()`.

## Authoring Checklist

- [ ] Test tile-edge coordinates (`tile * 1000 +- 1`), enclosed obstacles, and ramp boundaries in addition to centered open tiles.
- [ ] Verify naval Port sites, coastal landings, and pontoon banks when modifying canal or shoreline geometry.
- [ ] Run `pnpm benchmark:paths` or `pnpm benchmark:group-move` when changing pathfinding heuristics.

## Verification

- `pnpm test:sim`
- `pnpm check`
