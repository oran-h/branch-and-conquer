import type { GameState } from "@bac/shared";
import { navigable } from "../pathfinding";

/** The four orthogonal steps; a ship does not cut a corner of land. */
const STEPS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;

/**
 * How many water and bridge tiles a ship launched from the land tile
 * (tileX, tileY) can reach: every tile joined by an orthogonal chain of water
 * to the water that touches it. Zero when no water touches the tile. A small
 * number means a lake or a private canal that the ships can never leave.
 */
export function reachableWater(
  state: Pick<GameState, "map">,
  tileX: number,
  tileY: number,
): number {
  const { width, height } = state.map;
  const wet = (x: number, y: number) =>
    x >= 0 &&
    y >= 0 &&
    x < width &&
    y < height &&
    navigable(state as GameState, x, y);
  const seen = new Set<number>();
  const open: number[] = [];
  for (const [dx, dy] of STEPS) {
    const x = tileX + dx,
      y = tileY + dy;
    if (wet(x, y) && !seen.has(y * width + x)) {
      seen.add(y * width + x);
      open.push(y * width + x);
    }
  }
  while (open.length) {
    const index = open.pop()!;
    const x = index % width,
      y = Math.floor(index / width);
    for (const [dx, dy] of STEPS) {
      const nx = x + dx,
        ny = y + dy;
      if (wet(nx, ny) && !seen.has(ny * width + nx)) {
        seen.add(ny * width + nx);
        open.push(ny * width + nx);
      }
    }
  }
  return seen.size;
}
