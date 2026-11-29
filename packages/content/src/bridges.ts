import {
  TILE,
  type Battlefield,
  type BridgeSpan,
  type WeaponClass,
} from "@bac/shared";
import { TERRAIN_BRIDGE } from "./maps/terrain";

/** Health of every bridge span (#594), the same as a Turret. */
export const BRIDGE_HEALTH = 400;

/**
 * Percentage of a shot's damage (base plus research) dealt to a bridge, by
 * weapon class. Rifles barely chip the concrete, so a squad of Sentinels
 * cannot cut a crossing as quickly as cannons or grenades. Airstrike
 * missiles are not scaled: each deals `AIRSTRIKE_DAMAGE` to the span it hits.
 */
export const BRIDGE_DAMAGE_PERCENT: Readonly<Record<WeaponClass, number>> =
  Object.freeze({ rifle: 25, cannon: 100, explosive: 100 });

/**
 * The bridge spans of `map`: each 4-connected group of bridge tiles, at full
 * health, numbered in row-major order of the group's first tile, so the same
 * map always yields the same ids.
 */
export function findBridgeSpans(map: Battlefield): BridgeSpan[] {
  const { width, height, terrain } = map;
  const seen = new Uint8Array(terrain.length);
  const spans: BridgeSpan[] = [];
  for (let start = 0; start < terrain.length; start++) {
    if (terrain[start] !== TERRAIN_BRIDGE || seen[start]) continue;
    const tiles: number[] = [];
    const stack = [start];
    seen[start] = 1;
    while (stack.length) {
      const tile = stack.pop()!;
      tiles.push(tile);
      const x = tile % width,
        y = (tile - x) / width;
      const neighbours = [
        x > 0 ? tile - 1 : -1,
        x < width - 1 ? tile + 1 : -1,
        y > 0 ? tile - width : -1,
        y < height - 1 ? tile + width : -1,
      ];
      for (const next of neighbours)
        if (next >= 0 && !seen[next] && terrain[next] === TERRAIN_BRIDGE) {
          seen[next] = 1;
          stack.push(next);
        }
    }
    tiles.sort((a, b) => a - b);
    spans.push({
      id: spans.length + 1,
      tiles,
      health: BRIDGE_HEALTH,
      ...spanCentre(tiles, width),
    });
  }
  return spans;
}

/** The integer world centre of a span's tiles (the mean of their centres). */
export function spanCentre(
  tiles: readonly number[],
  width: number,
): { x: number; y: number } {
  let sumX = 0,
    sumY = 0;
  for (const tile of tiles) {
    const x = tile % width;
    sumX += x;
    sumY += (tile - x) / width;
  }
  const n = Math.max(1, tiles.length);
  return {
    x: Math.floor(((2 * sumX + n) * TILE) / (2 * n)),
    y: Math.floor(((2 * sumY + n) * TILE) / (2 * n)),
  };
}
