import type Phaser from "phaser";
import type { Battlefield } from "@bac/shared";
import { ALPINE_ART } from "../art/alpine-surface";
import { TILE_PIXELS as tile } from "./metrics";

/** Dress blocked cliffs and perimeter land with depth-sorted 3D bakes. */
export function alpineScenery(
  scene: Phaser.Scene,
  map: Battlefield,
  random: () => number,
) {
  const edgeShade = scene.add.graphics().setDepth(-0.82);
  const decorations: Phaser.GameObjects.GameObject[] = [edgeShade];
  const cliffs = new Map<number, Phaser.GameObjects.GameObject[]>();
  const terrain = (x: number, y: number) =>
    x < 0 || y < 0 || x >= map.width || y >= map.height
      ? undefined
      : map.terrain[y * map.width + x];
  const place = (
    key: string,
    frame: number,
    x: number,
    y: number,
    size: number,
    origin: number,
    groundShade: Phaser.GameObjects.Graphics,
    scenery: Phaser.GameObjects.GameObject[],
  ) => {
    const drawX = Math.max(
      size * 0.42,
      Math.min(x, map.width * tile - size * 0.42),
    );
    const drawY = Math.max(
      size * 0.57,
      Math.min(y, map.height * tile - size * 0.3),
    );
    groundShade.fillStyle(0x354e5a, 0.12);
    groundShade.fillEllipse(
      drawX + 9,
      drawY + size * 0.08,
      size * 0.8,
      size * 0.33,
    );
    groundShade.fillStyle(0x213b4a, 0.12);
    groundShade.fillEllipse(
      drawX + 3,
      drawY + size * 0.045,
      size * 0.6,
      size * 0.23,
    );
    scenery.push(
      scene.add
        .image(drawX, drawY, key, frame)
        .setOrigin(0.5, origin)
        .setDisplaySize(size, size)
        .setDepth(drawY),
    );
  };
  for (let y = 0; y < map.height; y++) {
    for (let x = 0; x < map.width; x++) {
      const type = terrain(x, y);
      const nearbyCliff =
        terrain(x - 1, y) === 1 ||
        terrain(x + 1, y) === 1 ||
        terrain(x, y - 1) === 1 ||
        terrain(x, y + 1) === 1;
      const perimeter = Math.min(x, y, map.width - 1 - x, map.height - 1 - y);
      if (type === 1) {
        const shade = scene.add.graphics().setDepth(-0.82);
        const scenery: Phaser.GameObjects.GameObject[] = [shade];
        cliffs.set(y * map.width + x, scenery);
        const mass =
          terrain(x - 1, y) === 1 &&
          terrain(x + 1, y) === 1 &&
          terrain(x, y + 1) === 1;
        place(
          ALPINE_ART.rocks,
          Math.floor(random() * 6),
          (x + 0.4 + random() * 0.2) * tile,
          (y + 0.52 + random() * 0.1) * tile,
          mass ? 98 + random() * 42 : 62 + random() * 32,
          0.63,
          shade,
          scenery,
        );
        if (!mass && nearbyCliff && random() < 0.36)
          place(
            ALPINE_ART.pines,
            Math.floor(random() * 4),
            (x + 0.18 + random() * 0.55) * tile,
            (y + 0.78) * tile,
            48 + random() * 30,
            0.74,
            shade,
            scenery,
          );
      } else if (
        type === 0 &&
        perimeter <= 3 &&
        random() < (perimeter <= 1 ? 0.35 : 0.13)
      ) {
        place(
          ALPINE_ART.pines,
          Math.floor(random() * 4),
          (x + 0.26 + random() * 0.51) * tile,
          (y + 0.3 + random() * 0.52) * tile,
          52 + random() * 38,
          0.74,
          edgeShade,
          decorations,
        );
      }
    }
  }
  return { cliffs, decorations };
}
