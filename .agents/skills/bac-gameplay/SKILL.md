---
name: bac-gameplay
description: >-
  Use when adding or changing units, buildings, weapons, abilities, upgrades,
  combat rules, economy, or Almanac entries in Branch & Conquer.
license: MIT
compatibility: "Branch & Conquer (Node 24, TypeScript, Vitest)"
allowed-tools: "Read Grep Glob Bash(pnpm test:sim) Bash(pnpm lab:*) Bash(pnpm check)"
metadata:
  schema_version: "1.0"
  kb_layer: "agent-skill"
  owner: "oran-h"
  domain: "gameplay"
  status: "active"
  applies_from_pr: "1"
  ssot_docs: "AGENTS.md,docs/gameplay.md,docs/architecture.md,docs/collaboration.md"
  bac_triggers_paths: "packages/content/src/,packages/simulation/src/systems/,packages/simulation/src/commands/,packages/simulation/src/targeting.ts,packages/simulation/src/target-rules.ts,apps/web/src/ui/almanac-data.ts"
  bac_triggers_surfaces: "parallel_combat_and_targeting,entity_containment"
  bac_specialist_role: "simulation"
---

# Gameplay Rules, Combat Parity & Economy

## Non-Negotiable Invariants

1. **Parallel Combat Path Parity:** Every weapon rule, `TARGET_RULES` update, damage modifier, or line-of-sight blocker (`smoke`) must apply consistently across:
   - Ordinary units (`packages/simulation/src/systems/combat.ts`)
   - Defenses (`packages/simulation/src/systems/defense.ts`)
   - Occupied strongpoints (`packages/simulation/src/garrisons/combat.ts`)
   - Strike and recon drones (`packages/simulation/src/systems/drones.ts`)
   - Underground tunnel combat (`packages/simulation/src/tunnels/`)
2. **Sight >= Reach Contract:** Every armed definition must see every target its weapon can reach (`vision >= range + maxUnitRadius + halfTileDiag`).
3. **Player Symmetry & Economic Integrity:** Both owners (`0` and `1`) obey identical costs, `POPULATION_LIMIT`, same-tick credit reservations (`availableCredits`), progressive harvester pricing (`isHarvester`), and proportional cancellation refunds based on stored `item.price`.
4. **Order Replacement & Almanac Sync:** New explicit player orders clear stale `lastAttackerId`, `retaliationPost`, or `guardPost` state as appropriate. Any new unit or building kind must also add its role entry to `apps/web/src/ui/almanac-data.ts` and choose an explicit audio profile or silence in `apps/web/src/soundscape/event-sound.ts`.

## Authoring Checklist

- [ ] Headless tests assert exact gameplay invariants (never negative credits, wrong owner mutations, or tests asserting buggy behavior).
- [ ] For new units/buildings, check `bac-threejs-pbr` for `tools/art-registry/contract.mjs` and PBR baking compliance.
- [ ] Run `pnpm lab` for quick combat matchups when tuning combat behavior.

## Verification

- `pnpm test:sim`
- `pnpm check`
