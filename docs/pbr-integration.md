# Render studio and PBR integration

## Scope of #447 / #458

This expands the original ground-only claim: it adds the offline Three.js render studio, replaces the core Headquarters/Tank/Harvester/Sentinel sheets and rock/tree/crystal props, retires the Classic/Realistic preference, and changes Verdant Divide canal and forest tiles. The canal/forest changes affect legal Port sites and routes; unchanged unit statistics do not imply unchanged gameplay or balance.

The current work covers Verdant Divide and procedural-map surface/props. Copper Spring and Alpine Spring retain their existing themes; a complete PBR conversion of those maps and the remaining unit roster is outside this PR. Shared settings, map geometry and art changes remain subject to maintainer review. The Buildings-tab integration belongs to #444 and the separate shortcut work in #456.

## Settings migration

The storage key remains bac-settings. parseSettings selects recognized fields and ignores the retired terrainStyle value (both classic and realistic). Sound, master volume, camera speed, game speed, hints and team markers are retained. Records predating category volumes receive the music/combat/interface defaults. Loading does not rewrite storage; the next settings save writes the recognized fields and removes terrainStyle. Broken or unavailable storage keeps the existing safe fallback. This changes a player-visible preference; it is not a transparent preservation of both old rendering modes. tests/unit/settings.test.ts covers both old choices through load, save and reload.

## Rebuilding assets

Use Node 24 and the pinned pnpm version. From the repository root:

```sh
pnpm install --frozen-lockfile
node tools/render-studio/fetch-assets.mjs
node tools/render-studio/export-tiles.mjs
node tools/render-studio/bake-verdant.mjs
node tools/render-studio/bake-units.mjs      # headquarters, tank, harvester
node tools/render-studio/bake-roster.mjs     # rigged infantry + full 42° PBR unit/structure roster
node tools/render-studio/bake-portraits.mjs  # 24° hero portraits (portraits-0/1.png)
node tools/render-studio/bake-props.mjs      # pines, granite-rocks, crystals
```

The bakers start local Vite servers and use Playwright Chromium/WebGL. Source textures live in ignored tools/render-studio/assets; generated images ship in apps/web/src/art. `tools/sprite-baker` (`pnpm bake:sprites` and `pnpm bake:sprites --check`) explicitly excludes all PBR-owned sheets and rejects `--only` for them, leaving only `recon`, `moss-rocks`, and `terrain` under the legacy baker so each shipped sheet has exactly one active bake pipeline. `bake-units.mjs` covers only `headquarters`, `tank`, and `harvester`, while rigged `soldier` is owned exclusively by `bake-roster.mjs`. The Repair Depot (`repair-depot`, #747) is a two-state structure sheet baked by `bake-roster.mjs repair-depot`: its spec sets `states: true`, so its two columns are built as state 0 (empty, door open) and state 1 (repairing, door down) at the fixed structure yaw instead of as rotations; the game shows column 1 only to the owner while a vehicle is inside. The newly merged `flak-truck` unit is outside this PBR roster/portrait bake list and uses its dedicated canvas art until a follow-up art pass adds it. Raster bytes may differ between browser/GPU versions; verify geometry, framing and texture inputs as well as image appearance.

## Validation and completion

Completion requires full headless checks, development and production browser journeys, a complete match for the map change, settings/audio regression coverage, and both-size observations of map/zoom/ship occlusion. Port placement and pathfinding must be checked against the changed canal banks. Track exact tested revisions and retain failures; historical reruns are not evidence for a newer tree. The earlier PR report's partial full-suite run is superseded only by a new complete result, not by combining unrelated old runs.
