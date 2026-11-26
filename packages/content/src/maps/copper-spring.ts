import type { Battlefield } from "@bac/shared";
import { tileCenter } from "../coordinates";
import { TERRAIN_OPEN, TERRAIN_ROCK, TERRAIN_WATER } from "./terrain";

const width = 40;
const height = 28;

/** The northwestern shelf. The other shelf is a half-turn of this one. */
export const COPPER_MESA = {
  left: 9,
  right: 21,
  northRim: [3, 3, 2, 2, 1, 1, 1, 1, 2, 2, 2, 3, 3],
  southRim: [7, 7, 8, 8, 9, 9, 9, 8, 8, 8, 8, 7, 7],
  rampTop: 4,
  rampBottom: 6,
} as const;

export function createCopperSpring(): Battlefield {
  const terrain = Array<number>(width * height).fill(TERRAIN_OPEN);
  const setPair = (x: number, y: number, tile: number) => {
    terrain[y * width + x] = tile;
    terrain[(height - 1 - y) * width + width - 1 - x] = tile;
  };

  // Ground movement follows the same grid rules as Verdant Divide. The
  // plateau and its two open shoulders are ordinary walkable tiles.
  const { left, northRim, southRim } = COPPER_MESA;
  for (const rim of [northRim, southRim]) {
    rim.forEach((row, column) => {
      setPair(left + column, row, TERRAIN_ROCK);
      const next = rim[column + 1];
      if (next !== undefined && next !== row)
        setPair(left + column, next, TERRAIN_ROCK);
    });
  }
  for (let y = 10; y <= 13; y++) {
    for (let x = 13; x <= 26; x++) {
      const dx = (x - 19.5) / 5.7;
      const dy = (y - 13.5) / 3.4;
      if (dx * dx + dy * dy <= 1) setPair(x, y, TERRAIN_WATER);
    }
  }

  return {
    id: "copper-spring",
    width,
    height,
    terrain,
    deposits: [
      { id: 1, ...tileCenter(7, 9), amount: 9000, capacity: 9000 },
      { id: 2, ...tileCenter(32, 18), amount: 9000, capacity: 9000 },
      {
        id: 3,
        ...tileCenter(24, 9),
        amount: 7000,
        capacity: 7000,
        tier: "rich",
      },
      {
        id: 4,
        ...tileCenter(15, 18),
        amount: 7000,
        capacity: 7000,
        tier: "rich",
      },
    ],
  };
}
