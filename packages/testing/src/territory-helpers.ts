import type { GameState, PlayerId } from "@bac/shared";
import { headquarters, isOwnable, tileOf } from "@bac/simulation";

/**
 * Test helper (#365): gives `player` a one-tile-wide owned corridor from its
 * headquarters to (toX, toY), along the shortest 4-neighbour path over
 * ownable tiles, so a test can stage connected territory far from home.
 * Returns the corridor's tiles, the target last.
 */
export function ownCorridor(
  state: GameState,
  player: PlayerId,
  toX: number,
  toY: number,
): { x: number; y: number }[] {
  const { width, height } = state.map;
  const start = tileOf(headquarters(state, player)!);
  const from = new Int32Array(width * height).fill(-1);
  const startIndex = start.tileY * width + start.tileX,
    target = toY * width + toX;
  from[startIndex] = startIndex;
  const queue = [startIndex];
  for (let head = 0; head < queue.length && from[target] === -1; head++) {
    const i = queue[head]!;
    const x = i % width,
      y = Math.floor(i / width);
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      const nx = x + dx,
        ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
      const j = ny * width + nx;
      if (from[j] !== -1 || !isOwnable(state, nx, ny)) continue;
      from[j] = i;
      queue.push(j);
    }
  }
  if (from[target] === -1) throw new Error(`No ownable path to ${toX},${toY}`);
  const path: { x: number; y: number }[] = [];
  for (let i = target; ; i = from[i]!) {
    path.unshift({ x: i % width, y: Math.floor(i / width) });
    state.territory!.owner[i] = player;
    state.territory!.progress[i] = 0;
    if (i === startIndex) break;
  }
  return path;
}

/**
 * Test helper (#365): gives `player` every ownable tile, so a test about
 * something else (a Port's bank, its ships) is not limited by territory.
 */
export function ownEverything(state: GameState, player: PlayerId): void {
  const { width } = state.map;
  state.territory!.owner.forEach((_, i) => {
    if (isOwnable(state, i % width, Math.floor(i / width)))
      state.territory!.owner[i] = player;
    state.territory!.progress[i] = 0;
  });
}
