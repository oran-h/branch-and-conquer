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

The bakers start local Vite servers and use Playwright Chromium/WebGL. Source textures live in ignored tools/render-studio/assets; generated images ship in apps/web/src/art. `tools/sprite-baker` (`pnpm bake:sprites` and `pnpm bake:sprites --check`) excludes every sheet listed in `PBR_OWNED_SHEETS` (`tools/sprite-baker/selection.mjs`), including naval `jet-ski` / `warship`, and rejects `--only` for those names. Remaining legacy baker outputs include `uav`, `troop-transport`, `attack-dog`, `observation-tower`, `crystal-extractor`, `engineer`, plus non-entity `recon`, `moss-rocks`, and `terrain`. `bake-units.mjs` covers only `headquarters`, `tank`, and `harvester`; rigged `soldier` and the wider roster (including `repair-depot` two-state sheets and two-row `anti-tank-drone` flight-phase sheets) are owned by `bake-roster.mjs`. All live `EntityKind`s now ship 3D sheets and 24° hero portraits, with only the 6 legacy sprite-baker entries remaining as `legacy-pending` in `tools/art-registry/contract.mjs`. Raster bytes may differ between browser/GPU versions; verify geometry, framing and texture inputs as well as image appearance.

## Adding a new unit or building

1. Add the `EntityKind` / content definition.
2. Register the kind in `tools/art-registry/contract.mjs` (bake owner, battlefield + hero requirements, or an explicit pending exception with issue link).
3. Add or reuse a Render Studio builder; bake 42° battlefield sheets for both teams and a 24° hero portrait when required.
4. Wire sheets and portraits in `apps/web/src/art/units3d` and keep `PRESENTATION` metadata in sync.
5. Run `pnpm art:verify` (also part of `pnpm test`) and play the unit in-game at `1366×768` and `1920×1080`.
6. Attach screenshots and complete the PR template **PBR Asset Compliance** section.

Silent 2D `PRESENTATION.draw` fallbacks may keep the game from crashing, but they are not compliance for `required-pbr` kinds. Pending canvas/legacy paths must stay listed with exception records until migrated.

## Art verification (#902)

`tools/art-registry/` is the catalogue contract. `pnpm art:verify` checks that every live `EntityKind` is registered, required team PNGs are readable with matching battlefield frame geometry, required hero cells fit both team portrait atlases, Render Studio sheets stay out of the legacy baker, and incomplete paths carry explicit exception records (positive issue + nonempty reason). Negative fixtures in `tests/unit/art-verify.test.ts` prove the gate fails on missing registry entries, portraits, team variants, wrong frame/atlas metadata, malformed exceptions, battlefield registration gaps, and ownership gaps.

## Validation and completion

Completion requires full headless checks, development and production browser journeys, a complete match for the map change, settings/audio regression coverage, and both-size observations of map/zoom/ship occlusion. Port placement and pathfinding must be checked against the changed canal banks. Track exact tested revisions and retain failures; historical reruns are not evidence for a newer tree. The earlier PR report's partial full-suite run is superseded only by a new complete result, not by combining unrelated old runs.
