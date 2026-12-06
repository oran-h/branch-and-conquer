# Sprite baker

Renders 3D models into sprite sheets for the 2D game. The game never loads the model or three.js; it only loads the PNG sheets this tool writes. `three` is a devDependency for this tool alone, and normal builds and tests do not run the tool.

## Run

```sh
pnpm install --frozen-lockfile
pnpm exec playwright install chromium   # once
pnpm bake:sprites            # writes only legacy-owned sheets (skips PBR-owned sheets)
pnpm bake:sprites --check    # writes nothing; compares legacy-owned sheets with committed PNGs
```

> **Pipeline ownership:** All migrated PBR unit, structure, portrait, and prop sheets (`headquarters`, `tank`, `harvester`, `soldier`, `medic`, `rpg-soldier`, `grenadier`, `shielded-sentinel`, `heavy-harvester`, `artillery`, `bulldozer`, `pontoon-bridgelayer`, `attack-helicopter`, `anti-tank-drone`, `drone`, `gunboat`, `turret`, `sniper-tower`, `iron-dome`, `refinery`, `port`, `tunnel-entrance`, `repair-depot`, `pines`, `granite-rocks`, `crystals`, `portraits`) are owned by the PBR render studio (`tools/render-studio`, see `docs/pbr-integration.md`). `pnpm bake:sprites` automatically skips them by default and rejects `--only=<name>` for any PBR-owned sheet so the legacy baker only maintains its remaining outputs (`recon`, `moss-rocks`, `terrain`) while preserving shared source models and checksums in `models/`.

The source models in `models/` are committed. The strike drone, the recon drone, the Bulldozer, the UAV, the Troop Transport and the Engineer have no model file: `procedural.js` builds them from three.js shapes, so they have no outside source or license. Their origin, license, and SHA-256 are in `models/README.md`, and the tool stops if a file's checksum is different.

The tool starts a local Vite server for this folder, opens `index.html` in headless Chromium, and writes one PNG per sheet into `apps/web/src/art/units3d/`:

| Sheet               | Files                                                | Frames                                                                    |
| ------------------- | ---------------------------------------------------- | ------------------------------------------------------------------------- |
| `soldier`           | `soldier-0.png`, `soldier-1.png`                     | 16 directions × 9 poses, 96 px                                            |
| `anti-tank-drone`   | `anti-tank-drone-0.png`, `anti-tank-drone-1.png`     | 16 directions per rotor phase, 2 phases, 64 px                            |
| `tank`              | `tank-0.png`, `tank-1.png`                           | 16 directions, 96 px                                                      |
| `attack-helicopter` | `attack-helicopter-0.png`, `attack-helicopter-1.png` | 16 directions, 96 px (body only; the game draws the main and tail rotors) |
| `medic`             | `medic-0.png`, `medic-1.png`                         | 16 directions, 96 px                                                      |
| `grenadier`         | `grenadier-0.png`, `grenadier-1.png`                 | 16 directions, 136 px                                                     |
| `rpg-soldier`       | `rpg-soldier-0.png`, `rpg-soldier-1.png`             | 16 directions, 96 px                                                      |
| `harvester`         | `harvester-0.png`, `harvester-1.png`                 | 16 directions, 80 px                                                      |
| `heavy-harvester`   | `heavy-harvester-0.png`, `heavy-harvester-1.png`     | 16 directions, 96 px                                                      |
| `drone`             | `drone-0.png`, `drone-1.png`                         | 16 directions, 64 px; a model built in code (`procedural.js`)             |
| `recon`             | `recon-0.png`, `recon-1.png`                         | 16 directions, 72 px; a model built in code (`procedural.js`)             |
| `uav`               | `uav-0.png`, `uav-1.png`                             | 16 directions, 96 px; a model built in code (`procedural.js`)             |
| `troop-transport`   | `troop-transport-0.png`, `troop-transport-1.png`     | 16 directions, 96 px; a model built in code (`procedural.js`)             |
| `attack-dog`        | `attack-dog-0.png`, `attack-dog-1.png`               | 16 directions, 96 px; a model built in code (`procedural.js`)             |
| `engineer`          | `engineer-0.png`, `engineer-1.png`                   | 16 directions, 96 px; a model built in code (`procedural.js`)             |
| `observation-tower` | `observation-tower-0.png`, `observation-tower-1.png` | 1 view, 160 px; a model built in code (`procedural.js`)                   |
| `crystal-extractor` | `crystal-extractor-0.png`, `crystal-extractor-1.png` | 1 view, 128 px; a model built in code (`procedural.js`)                   |
| `headquarters`      | `headquarters-0.png`, `headquarters-1.png`           | 1 frame, 368 px, built in code (`compound.js`)                            |
| `gunboat`           | `gunboat-0.png`, `gunboat-1.png`                     | 16 directions, 96 px                                                      |
| `port`              | `port-0.png`, `port-1.png`                           | 1 frame, 256 px                                                           |
| `moss-rocks`        | `moss-rocks.png`                                     | 6 weathered rock models, 256 px                                           |
| `terrain`           | `terrain.png`                                        | 4 rocks, 4 crystals, then the same 4 crystals exhausted, 96 px            |

It also writes `output/sprite-baker/<sheet>-contact.png` (ignored by git): each team's grid on the game's ground color, for review.

For each sheet it prints the `origin`: where the model's ground position is inside a frame. Copy it into `apps/web/src/art/units3d/index.ts` if a sheet's camera settings change.

## Reproducing the committed sheets

The tool is built so that the same inputs give the same pixels on any machine:

- **Rendering.** Chromium renders with SwiftShader, its built-in software renderer (`--use-angle=swiftshader`), on every platform. No GPU or display is needed, so the tool also runs in a container. The driver's own antialiasing is off; edges are smoothed by rendering each frame at 4× size and averaging.
- **Everything after rendering** is plain arithmetic in `pixels.js`: the 4× averaging, the terrain recoloring, the ground shadow, the team ring, the outline, and the layering. The 2D canvas is not used, because its scaling and antialiasing differ between platforms.
- **The PNG files** are written by `png.mjs` (8-bit RGBA, no row filtering), not by the browser.

`--check` bakes again and compares with the committed sheets:

- identical bytes pass;
- identical pixels with different PNG compression pass, and the output says so;
- otherwise it prints how many pixels differ and by how much, and fails (exit code 1) unless at most 2% of pixels differ and no color channel differs by more than 24 of 255.

The committed sheets were baked on macOS (arm64) with the Chromium that the pinned `@playwright/test` installs. An earlier version of this tool used the 2D canvas for scaling and drawing, and its sheets did not reproduce on Linux arm64 (about 12.6% of pixels differed); the canvas steps were replaced for that reason. With the current pipeline, the maintainer's isolated Linux arm64 environment reproduced the Sentinel sheets with identical pixels (#29). If a bake still differs somewhere, the remaining cause would be SwiftShader's rendering itself, and `--check` prints the renderer name and the measured difference.

## Options

| Option             | Meaning                                              |
| ------------------ | ---------------------------------------------------- |
| `--check`          | Compare with the committed sheets instead of writing |
| `--only=harvester` | Bake or check one sheet                              |

Everything else is in `sheets.js`: which models go into each sheet, frame size, camera extent, pose, hidden parts, and colors. The fields are described at the top of the `SHEETS` list. The camera tilt (55°) and supersampling (4×) are constants at the top of `bake.js`.

## How frames map to the game

For each row of a directional sheet, column `i` shows the unit facing the screen angle `i × 22.5°`, measured like the simulation's `facing`: 0 is right, and angles grow clockwise on screen, so column 4 faces down. The model's yaw for each frame is corrected for the camera tilt, so the _projected_ front matches that angle. The game picks a frame with `directionFrame(facing)` in `apps/web/src/art/units3d/direction.ts`.

## Pose and colors

- **Sentinel.** Row 0 holds the standing pose from the first moment of `Idle_Shoot`. Rows 1–8 sample `Run_Gun` at eighths of a full cycle in each of the same 16 directions. Every row uses the standing pose’s scale and foot anchor. The renderer selects a run row from ground distance traveled and uses row 0 when stationary and for portraits. The model carries every weapon of its kit, and all but one are hidden. Its helmet and vest share one material, `Character_Main`, which is painted in a deep shade of the team color.
- **Medic.** The Sentinel's model and pose, holding the pistol instead of the rifle. `colors` paints `Character_Main` (helmet and vest) white for both teams, and `Pants` carries the team color. The game draws a red-cross badge beside the head at runtime.
- **RPG soldier.** The Sentinel's model, pose and team colors, holding the kit's `RocketLauncher` instead of the rifle.
- **Shielded Sentinel.** The Sentinel's model and standing pose with the rifle, plus a wooden heater shield (`shield.glb`) added with `attach`: a second model scaled to a given height and placed beside the fitted figure. It turns with the figure in each direction.
- **Turret.** A gun on a round base, baked in 16 directions so the gun follows the target. `Orange` carries the team color and the rest is tinted slightly toward it. The game no longer draws the flat barrel over it.
- **Sniper tower.** A wooden guard tower in one frame. Its roof, `Celing` (the model's spelling), carries the team color. The game still draws the rifle at the platform, turning toward the target.
- **Bulldozer.** A tracked dozer built in `procedural.js` with a yellow front blade, cab and ripper. `Dozer_Paint` carries the team color.
- **Headquarters.** The main container's material, `Blue`, is painted in the team color.
- **Harvester.** The rover has one textured material and no separate part for a team color, so the whole model is tinted toward the team color and stands on a team ring.
- **Rocks and crystals.** The rendered pixels are recolored (`recolor` in `pixels.js`): rocks to a grey-green stone and crystals to a muted green, to match the map's earlier look. The crystals are baked a second time in a dark, dull green (`depleted`) for empty deposits. The game switches to those frames rather than tinting the sprites at runtime.
- **Recon drone.** A quadcopter built in `procedural.js`: its top shell, `Recon_Paint`, carries the team color, and orange stripes on the front arms show its heading. Like the strike drone it has no ring or shadow; the game draws the shadow below it.
- **Anti-tank drone.** The body and rotors are baked from an original rigged mesh. Frames 0–15 show the first blade phase and 16–31 the second. Its ground shadow is drawn separately in the game, with a fixed light direction.
- Every figure gets a one-pixel dark outline. Ground units also get a baked ground shadow and, where set, a ring in the game's team color.

## Adding another sprite

1. Add the model under `models/`, with its source, license, and checksum in `models/README.md` and its checksum in `MODELS` in `sheets.js`.
2. Add it to a sheet in `sheets.js`, or add a new sheet.
3. For a unit or building, add an entry in `SHEETS` in `apps/web/src/art/units3d/index.ts` with `frame`, `displaySize`, `origin`, and `height`. For terrain, extend `TERRAIN_SHEET.frames` there.
4. Record the source and license in `ASSETS.md`.
