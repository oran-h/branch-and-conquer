---
name: bac-computer-ai
description: >-
  Use when modifying Computer AI planners, difficulty profiles, economy/budget
  reservations, naval/air/siege tactics, or tutorial opponent behavior in
  Branch & Conquer.
license: MIT
compatibility: "Branch & Conquer (Node 24, TypeScript, Vitest)"
allowed-tools: "Read Grep Glob Bash(pnpm test:sim) Bash(pnpm check)"
metadata:
  schema_version: "1.0"
  kb_layer: "agent-skill"
  owner: "oran-h"
  domain: "computer-ai"
  status: "active"
  applies_from_pr: "1"
  ssot_docs: "AGENTS.md,docs/architecture.md,docs/naval-fleet.md"
  bac_triggers_paths: "packages/computer-ai/,packages/testing/src/opponent,packages/testing/src/difficulty"
  bac_triggers_surfaces: "ai_budget_and_planning"
  bac_specialist_role: "ai"
---

# Computer AI Planning, Budget Accounting & Recovery

## Non-Negotiable Invariants

1. **Fair-Play Observation Boundary:** Opponent planners must read only `observe(state, player)` and issue the exact same legal commands as a human player—never peek at hidden enemy units, mines, credits, or unrevealed terrain.
2. **Unified Single-Tick Cumulative Budget:** Trace every credit reservation across sequential planners called in `packages/computer-ai/src/index.ts`. Combined cost of existing `pendingCommands` + newly planned units (`productionPrice`) + buildings + upgrades/research in one tick must never exceed available credits.
3. **Zero-Unit Wipeout Recovery:** Verify state machines when the AI loses its last critical asset (`count === 0`: last Harvester, Port, Gunboat, or Transport) while `saving === true`. Never place early returns like `if (!boat) return result` ahead of replacement purchasing logic.
4. **Bounded Secondary Squad Allocation:** Incidental objectives (supply crates, repair depots, scouts, trenches, strategic objectives) must enforce an explicit squad cap counting both units already en route (`onTheirWay`) and newly eligible `candidates` so the main combat force is never drained.

## Authoring Checklist

- [ ] Test tight-budget ticks where pending reservations plus two sequential planner requests would otherwise overspend.
- [ ] Test Normal and Hard profiles independently, plus zero-unit recovery scenarios.
- [ ] Keep opponent state stateless across ticks so saved-game and recovery continuation work identically.

## Verification

- `pnpm test:sim`
- `pnpm check`
