---
name: bac-security
description: >-
  Use when modifying Fog-of-War observation, command validation, untrusted
  save/replay/URL parsing, DOM rendering, or adding third-party tools or skills
  in Branch & Conquer.
license: MIT
compatibility: "Branch & Conquer (Node 24, TypeScript, Vitest)"
allowed-tools: "Read Grep Glob Bash(pnpm test) Bash(pnpm check)"
metadata:
  schema_version: "1.0"
  kb_layer: "agent-skill"
  owner: "oran-h"
  domain: "security"
  status: "active"
  applies_from_pr: "1"
  ssot_docs: "AGENTS.md,SECURITY.md,docs/architecture.md"
  bac_triggers_paths: "packages/simulation/src/observation.ts,packages/simulation/src/commands/validation.ts,apps/web/src/saved-game.ts,apps/web/src/replay/,apps/web/src/ui/"
  bac_triggers_surfaces: "fog_of_war_and_observation,save_restore_and_compatibility"
  bac_specialist_role: "simulation"
---

# Security, Trust Boundaries & Fog-of-War Confidentiality

## Non-Negotiable Invariants

1. **Zero Fog-of-War & Hidden-Information Leaks:** `observe(state, player)` (`packages/simulation/src/observation.ts`) must never expose enemy units outside sight, camouflaged units (`camouflagedUntil`), hidden mines, opponent credits/research, global creation counters (`nextId`, `nextProductionId` sanitized to `0`), or hidden shooter origins (`HIDDEN_SOURCE = 0`). Command rejection messages must not act as an entity-ID or enemy-mine oracle.
2. **Untrusted Save / Replay / URL Boundaries:** `parseSavedGame()` (`apps/web/src/saved-game.ts`) and `.bacreplay` loaders must enforce size caps (`MAX_SAVE_CHARS`), `Object.hasOwn` (preventing `__proto__`/`constructor` prototype pollution), safe integer bounds, terrain integrity against fresh maps, and atomic non-destructive refusal.
3. **Web DOM XSS & Injection Prevention:** Never assign interpolated or untrusted strings to `innerHTML`, `outerHTML`, or `insertAdjacentHTML`; build DOM nodes with `textContent` and explicit element APIs. Never use `eval()` or `new Function()`.
4. **Command Authority & Secret Hygiene:** Every command must verify `entity.owner === issuerPlayer`. Never commit `.env*`, API keys, private keys, or personal filesystem paths. Scan any external third-party skill or plugin before enabling it.

## Trust Boundary Note

- `serialize()`/`restore()` in `packages/simulation/src/serialization.ts` is an internal trusted-snapshot boundary; untrusted browser/file input validation belongs at `apps/web/src/saved-game.ts` and replay loaders.

## Verification

- `pnpm test`
- `pnpm check`
