import type { Battlefield, ObjectiveSpec } from "@bac/shared";
import { tileCenter } from "../coordinates";
import { TERRAIN_OPEN, TERRAIN_WATER, TERRAIN_FOREST } from "./terrain";

/** Half-turn symmetric home islands, with two sea lanes around a central island. */
export function createTidalReach(): Battlefield {
  const width = 72;
  const height = 48;
  const terrain = Array<number>(width * height).fill(TERRAIN_WATER);
  const pair = (x: number, y: number, tile: number) => {
    terrain[y * width + x] = tile;
    terrain[(height - 1 - y) * width + width - 1 - x] = tile;
  };
  for (let y = 17; y <= 30; y++)
    for (let x = 5; x <= 18; x++) pair(x, y, TERRAIN_OPEN);
  // Rounded outer shores leave the inland economy and facing port banks clear.
  for (let y = 19; y <= 28; y++)
    for (let x = 3; x <= 4; x++) pair(x, y, TERRAIN_OPEN);
  for (let x = 7; x <= 14; x++) {
    pair(x, 16, TERRAIN_OPEN);
    pair(x, 31, TERRAIN_OPEN);
  }
  for (let y = 20; y <= 27; y++)
    for (let x = 32; x <= 39; x++) pair(x, y, TERRAIN_OPEN);
  for (const [x, y] of [
    [6, 19],
    [7, 19],
    [6, 28],
    [8, 30],
    [33, 20],
  ] as const)
    pair(x, y, TERRAIN_FOREST);
  return {
    id: "tidal-reach",
    width,
    height,
    terrain,
    deposits: [
      { id: 1, ...tileCenter(10, 22), amount: 9000 },
      { id: 2, ...tileCenter(61, 25), amount: 9000 },
      { id: 3, ...tileCenter(10, 28), amount: 9000 },
      { id: 4, ...tileCenter(61, 19), amount: 9000 },
      { id: 5, ...tileCenter(34, 22), amount: 4000 },
      { id: 6, ...tileCenter(37, 25), amount: 4000 },
    ],
    objectives: [
      {
        id: "central-atoll",
        label: "A",
        name: "Central Island Beachhead",
        type: "naval",
        tileX: 36,
        tileY: 23,
        ...tileCenter(36, 23),
        captureRadiusTiles: 4,
        buildPrivilege: "naval",
        buildRadiusTiles: 5,
        linkedDepositIds: [5, 6],
      },
    ] satisfies ObjectiveSpec[],
  };
}
