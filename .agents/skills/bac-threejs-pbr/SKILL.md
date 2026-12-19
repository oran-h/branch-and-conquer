---
name: bac-threejs-pbr
description: >-
  Use when building Three.js Render Studio models, baking 42-degree battlefield
  PBR sprite sheets or 24-degree hero portraits, or updating the art registry
  in Branch & Conquer.
license: MIT
compatibility: "Branch & Conquer (Node 24, Three.js 0.170.0, Playwright WebGL)"
allowed-tools: "Read Grep Glob Bash(pnpm art:verify) Bash(node tools/render-studio/*)"
metadata:
  schema_version: "1.0"
  kb_layer: "agent-skill"
  owner: "oran-h"
  domain: "threejs-pbr"
  status: "active"
  applies_from_pr: "902"
  ssot_docs: "AGENTS.md,docs/pbr-integration.md"
  bac_triggers_paths: "tools/render-studio/,tools/art-registry/,tools/sprite-baker/,apps/web/src/art/"
  bac_triggers_surfaces: "pbr_and_entity_registry"
  bac_specialist_role: "ui_input"
---

# Three.js Render Studio & PBR Asset Pipeline

## Architecture Boundary

- Three.js (`three@0.170.0`) runs exclusively in the offline asset baking pipeline under `tools/render-studio/` (driven via local Vite + Playwright Chromium WebGL) to produce pre-baked PNG sheets and portrait atlases shipped in `apps/web/src/art/`. Do not import Three.js into runtime game simulation or browser battle scenes.

## Mandatory Workflow for New or Changed Units & Buildings

1. **Register in Art Contract:** Add every live `EntityKind` to `tools/art-registry/contract.mjs` with its bake owner (`bake-units.mjs`, `bake-roster.mjs`, etc.), battlefield frame geometry, and hero portrait coordinates. Never invent convenience exceptions; pending legacy paths require an explicit exception record with positive issue number and non-empty reason.
2. **Build & Bake in Three.js Render Studio:**
   - Reuse shared materials (`tools/render-studio/materials.js`), rigs (`soldier-rig.js`), and builders (`roster-3d.js`, `naval-3d.js`, `assets-3d.js`). Verify every referenced material key exists on `mats`.
   - Bake both team variants (`0` and `1`) at the 42-degree battlefield camera angle and 24-degree hero portrait atlas where required (`bake-units.mjs`, `bake-roster.mjs`, `bake-portraits.mjs`, `bake-props.mjs`).
3. **Exclude from Legacy Baker:** Keep every Render Studio sheet listed in `PBR_OWNED_SHEETS` (`tools/sprite-baker/selection.mjs`) so `pnpm bake:sprites` never overwrites PBR sheets.
4. **Wire Runtime Art & Almanac:** Wire sheets/portraits in `apps/web/src/art/units3d` and keep `PRESENTATION` metadata and `apps/web/src/ui/almanac-data.ts` synchronized. Do not treat a silent 2D `PRESENTATION.draw` fallback as PBR compliance.

## Verification

- `pnpm art:verify` (also runs `tests/unit/art-verify.test.ts` inside `pnpm test`)
- Visually inspect rendered units and portraits in-game at `1366x768` and `1920x1080`
