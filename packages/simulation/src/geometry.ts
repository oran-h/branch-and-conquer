import type { Point, PlayerId } from "@bac/shared";

export const distance = (a: Point, b: Point): number =>
  Math.hypot(a.x - b.x, a.y - b.y);

export const point = (e: Point): Point => ({ x: e.x, y: e.y });

export const other = (owner: PlayerId): PlayerId => (owner === 0 ? 1 : 0);

/** Selects the tuple entry for `owner` without dynamic property lookup. */
export function playerSlot<T>(pair: readonly [T, T], owner: PlayerId): T {
  if (owner === 0) return pair[0];
  if (owner === 1) return pair[1];
  throw new Error("Invalid player id");
}
