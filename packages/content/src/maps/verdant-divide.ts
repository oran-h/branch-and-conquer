import type { Battlefield } from "@bac/shared";
import { tileCenter } from "../coordinates";

/** Fixed competitive layout; the seed changes ground detail, not starting fairness. */
export function createBattlefield(): Battlefield {
  const width = 40,
    height = 28;
  const terrain = Array<number>(width * height).fill(0);
  const rocks: [number, number][] = [
    [17, 3],
    [18, 3],
    [17, 4],
    [18, 4],
    [16, 5],
    [17, 5],
    [17, 11],
    [18, 11],
    [17, 12],
    [18, 12],
    [12, 18],
    [13, 18],
    [12, 19],
    [13, 19],
    [11, 20],
    [7, 3],
    [8, 3],
    [7, 4],
  ];
  for (const [x, y] of rocks) {
    terrain[y * width + x] = 1;
    terrain[(height - 1 - y) * width + (width - 1 - x)] = 1;
  }
  return {
    width,
    height,
    terrain,
    deposits: [
      { id: 1, ...tileCenter(8, 8), amount: 9000, capacity: 9000 },
      { id: 2, ...tileCenter(31, 19), amount: 9000, capacity: 9000 },
      { id: 3, ...tileCenter(20, 7), amount: 7000, capacity: 7000 },
      { id: 4, ...tileCenter(19, 20), amount: 7000, capacity: 7000 },
    ],
  };
}
