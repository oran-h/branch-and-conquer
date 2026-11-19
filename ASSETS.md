# Asset attribution

- Entity sprites, battlefield texture, crystal artwork, UI marks, and generated audio: original project code, MIT license. No Command & Conquer/Red Alert assets are used.
- Verdant Divide meadow (`apps/web/src/art/verdant-meadow.jpg`): original AI-generated overhead ground artwork created with OpenAI ImageGen for this project, distributed under the project MIT license. The road, base pads and markings are drawn by the game.
- Meadow detail (`apps/web/src/art/meadow-detail.jpg`): grayscale, resized diffuse texture from [Leafy Grass](https://polyhaven.com/a/leafy_grass), released under CC0 1.0.
- Mossy rocks (`apps/web/src/art/units3d/moss-rocks.png`): six pre-rendered views of [Rock Moss Set 01](https://polyhaven.com/a/rock_moss_set_01) by Kless Gyzen, released under CC0 1.0. The bundled source and its checksum are documented under `tools/sprite-baker/models/`.
- Other baked sprite sheets (`apps/web/src/art/units3d/*.png`: Sentinel, Medic (the Sentinel model repainted), tank, harvester, headquarters, rocks, and crystals): rendered by `tools/sprite-baker` from the unmodified models in `tools/sprite-baker/models/`, all by Quaternius (https://quaternius.com) from the Toon Shooter Game Kit, Ultimate Space Kit, Cube World Kit, and the single `Tank` model on Poly Pizza (https://poly.pizza/m/Dc4k4CooN3), released under CC0 1.0 (public domain, https://creativecommons.org/publicdomain/zero/1.0/). CC0 permits redistributing the models and the sprites derived from them. Per-file sources and checksums: `tools/sprite-baker/models/README.md`. Rebuild with `pnpm bake:sprites`; verify with `pnpm bake:sprites --check`.
- three.js (development tool only, not shipped with the game): MIT license, https://github.com/mrdoob/three.js
- Barlow and Barlow Condensed: Jeremy Tribby and contributors, SIL Open Font License 1.1. Bundled through `@fontsource/barlow` and `@fontsource/barlow-condensed`; license texts are included in the public `licenses/` directory and production build. https://github.com/jpt/barlow
- Phaser: MIT license, https://github.com/phaserjs/phaser

All runtime assets are generated locally or bundled in the production build. Add a source and license here for new third-party assets.
