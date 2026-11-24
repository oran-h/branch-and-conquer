# Source models

The third-party models listed below are by Quaternius and released under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). They were downloaded on 2026-11-12 from each pack's official download folder, linked from the pack page, except `tank.glb`, which was downloaded the same day from the author's page on Poly Pizza, where Quaternius publishes single models under CC0.
`sniper-tower.glb`, `turret.glb` and `shield.glb` were downloaded on 2026-11-20 from the same Poly Pizza author page (#412).

| File                 | Original file                            | Pack                                                                                            | SHA-256                                                            |
| -------------------- | ---------------------------------------- | ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| `soldier.gltf`       | `Characters/glTF/Character_Soldier.gltf` | **Toon Shooter Game Kit** (December 2022), https://quaternius.com/packs/toonshootergamekit.html | `d1395255f7cfa8f766369e37e724fa44e2895a46a719d17f720c9c78b014a901` |
| `headquarters.gltf`  | `Environment/glTF/Structure_3.gltf`      | **Toon Shooter Game Kit** (December 2022), https://quaternius.com/packs/toonshootergamekit.html | `d1bb55a3c13c1d10d67449e5562d8dcadffcf48cd661961f3850b6910fb6ddc7` |
| `harvester.gltf`     | `Vehicles/GLTF/Rover_1.gltf`             | **Ultimate Space Kit** (March 2023), https://quaternius.com/packs/ultimatespacekit.html         | `45851ac7cb29e01f68b6d70b1bb14767ba6ea0920c2eae6b4a19fcea57d1f805` |
| `rock-1.gltf`        | `Environment/GLTF/Rock_1.gltf`           | **Ultimate Space Kit** (March 2023), https://quaternius.com/packs/ultimatespacekit.html         | `2d2f7f1a682e3d139f62f1587a21b2b85804beab2e4b3944fa91472c69ca95b6` |
| `rock-2.gltf`        | `Environment/GLTF/Rock_2.gltf`           | **Ultimate Space Kit** (March 2023), https://quaternius.com/packs/ultimatespacekit.html         | `58c49713fbcc54c659b332f2570d54ee05ee0c08da62791f7f2fb6aedd2011de` |
| `rock-3.gltf`        | `Environment/GLTF/Rock_3.gltf`           | **Ultimate Space Kit** (March 2023), https://quaternius.com/packs/ultimatespacekit.html         | `c9504983124efc901f5009d52244299bfd30e9f696cf85abcb3729598fd0a325` |
| `rock-large-1.gltf`  | `Environment/GLTF/Rock_Large_1.gltf`     | **Ultimate Space Kit** (March 2023), https://quaternius.com/packs/ultimatespacekit.html         | `a67266c78c6a1c76c2355a00642ed2d4bf829ecda2972cdf708c744de79e50fc` |
| `crystal-big.gltf`   | `Environment/glTF/Crystal_Big.gltf`      | **Cube World Kit** (August 2023), https://quaternius.com/packs/cubeworldkit.html                | `f59b61527ad1596811cfc5082ba74c2af15aca1f30eb6e6cd5b35a3a09d9d49d` |
| `tank.glb`           | `Tank` (binary glTF)                     | Quaternius, https://poly.pizza/m/Dc4k4CooN3                                                     | `54362a8834bf2920a1de44fc9cdbd258730c6498bbe223f3a0d49001b1474a4f` |
| `crystal-small.gltf` | `Environment/glTF/Crystal_Small.gltf`    | **Cube World Kit** (August 2023), https://quaternius.com/packs/cubeworldkit.html                | `5ba846a8688282c80563c196ffd32f8e4c82f8c0635b1ca708ec065798fa08c0` |
| `sniper-tower.glb`   | `Guard Tower` (binary glTF)              | Quaternius, https://poly.pizza/m/sbaM8I229r                                                     | `243c02ee88b725de132531aee7dfb9f57b4c1bd3335e59da085c5be3719dc244` |
| `turret.glb`         | `Turret Gun` (binary glTF)               | Quaternius, https://poly.pizza/m/ekTQhbJId7                                                     | `1f734f4ea8a07899a32fc8afa91a888902c1a3fe8c4120bfeeefe2eaac8e79db` |
| `shield.glb`         | `Shield` (binary glTF)                   | Quaternius, https://poly.pizza/m/srN1KGAO7f                                                     | `0421c6a6bcca2cdd5a18f72f6436e5679a423744979c6019b60bb3139347180f` |

Each file in the table is the author's original, byte for byte: it was only renamed. Each is self-contained (geometry, animations, and any texture are embedded). The same checksums are in `../sheets.js`, and `run.mjs` refuses to bake if a file does not match.

CC0 places the models in the public domain: they can be copied, changed, and redistributed, including the sprites rendered from them, without permission or credit. Credit is given here by choice.

## Mossy rocks

`rock-moss-set.glb` bundles the geometry and 1K JPEG textures of [Rock Moss Set 01](https://polyhaven.com/a/rock_moss_set_01) by Kless Gyzen under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). The 1K glTF and its dependencies were downloaded from Poly Haven, verified against the published checksums, and repackaged into one GLB without changing geometry or texture data.

SHA-256: `451599a92e375059fda4c11fc9265e35dde547df6dbc65a6f0572b4d72ae9e88`.

CC0 places the models in the public domain: they can be copied, changed, and redistributed, including the sprites rendered from them, without permission or credit. Credit is given here by choice.

The Attack Helicopter, `attack-helicopter.glb`, is original project artwork under the project MIT license. `make-helicopter-model.mjs` in this folder generates it from simple solids through the shared `gltf-builder.mjs`, so `node tools/sprite-baker/models/make-helicopter-model.mjs` rewrites it byte for byte. Its main blades are not in the model, and its tail blades are a separate `Tail_Rotor` node that the sheet hides (the game draws both spinning; hidden, the tail blades still count in the bake's fit). `Heli_Paint` takes the team color. SHA-256: `92c02ea81d6f03642b1a7eb576702ec876dc393ee7609a548ec98fadd313b3d5`.

The original project drone, `anti-tank-drone.glb`, is distributed under the project MIT license. Its mesh includes a beveled body, team-painted panels, a canopy, four rotor guards and an animated `RotorSpin` clip. SHA-256: `e96fe8a4e62d7762744023ee3e50e482ede43706e0bb7163ef2d730be5db7c89`.

The Gunboat and the Port, `gunboat.glb` and `port.glb`, are original project artwork under the project MIT license. They are generated by `make-ship-models.mjs` in this folder from simple solids with named materials (`Hull_Paint` and `Roof_Paint` take the team color), so `node tools/sprite-baker/models/make-ship-models.mjs` rewrites them byte for byte. SHA-256: `gunboat.glb` `92ee7aeb9ed087e984aa0bf0f2b82aa25f8510c2c4d4c3adb495452812784e9f`, `port.glb` `5e78819dc01fa572bd5ee979373f7de4ccb16758abf6687bfc40b0b0a0f0cef5`.

Since #316 the headquarters sheets are no longer rendered from `headquarters.gltf`: the army base is built from simple shapes in `../compound.js` (original project art, MIT license) and baked by the same tool. The model and its attribution stay here for provenance.
