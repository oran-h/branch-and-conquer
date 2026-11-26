import type { Battlefield } from "@bac/shared";
import { tileCenter } from "../coordinates";

const WIDTH = 40;
const HEIGHT = 28;
const LAKE = 2;
const ROCK = 1;

export const ALPINE_HEADQUARTERS = [
  [6, 20],
  [33, 7],
] as const;

export function createAlpineSpring(): Battlefield {
  const terrain = Array<number>(WIDTH * HEIGHT).fill(0);
  const set = (x: number, y: number, value: number) => {
    terrain[y * WIDTH + x] = value;
    terrain[(HEIGHT - 1 - y) * WIDTH + WIDTH - 1 - x] = value;
  };

  // The lake has two passable banks and no ground crossings.
  for (let y = 0; y < HEIGHT / 2; y++)
    for (let x = 0; x < WIDTH; x++)
      if (((x - 19.5) / 8.4) ** 2 + ((y - 13.5) / 5.2) ** 2 <= 1)
        set(x, y, LAKE);

  // The cliffs frame the valley without pinching either ground route.
  const cliffs = [
    [0, 2, 8],
    [1, 2, 7],
    [2, 1, 5],
    [3, 1, 4],
    [4, 0, 2],
    [5, 0, 2],
    [6, 0, 1],
    [7, 0, 1],
    [8, 0, 0],
    [9, 0, 1],
    [10, 0, 0],
    [1, 18, 22],
    [2, 17, 21],
    [3, 18, 20],
    [4, 18, 19],
    [6, 13, 14],
    [7, 14, 15],
    [8, 15, 15],
  ] as const;
  for (const [y, left, right] of cliffs)
    for (let x = left; x <= right; x++) set(x, y, ROCK);

  return {
    id: "alpine-spring",
    width: WIDTH,
    height: HEIGHT,
    terrain,
    cableCar: { stations: [tileCenter(12, 17), tileCenter(27, 10)] },
    deposits: [
      { id: 1, ...tileCenter(8, 22), amount: 9000, capacity: 9000 },
      { id: 2, ...tileCenter(31, 5), amount: 9000, capacity: 9000 },
      {
        id: 3,
        ...tileCenter(12, 10),
        amount: 7000,
        capacity: 7000,
        tier: "rich",
      },
      {
        id: 4,
        ...tileCenter(27, 17),
        amount: 7000,
        capacity: 7000,
        tier: "rich",
      },
    ],
  };
}
