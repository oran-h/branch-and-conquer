import { TILE, type TunnelTile, type Point } from "@bac/shared";
import { tileCenter } from "./coordinates";

export const TUNNEL_TILE_COST = 20;
/** Two seconds per priced underground block at 20 simulation ticks per second. */
export const TUNNEL_BUILD_TICKS_PER_TILE = 40;
export const TUNNEL_MAX_STEPS = 24;
export const TUNNEL_SPEED_PERCENT = 80;

/** Deterministic horizontal-then-vertical route; terrain above does not divert it. */
export function tunnelRoute(start: TunnelTile, end: TunnelTile): Point[] {
  const steps =
    Math.abs(end.tileX - start.tileX) + Math.abs(end.tileY - start.tileY);
  if (!Number.isSafeInteger(steps) || steps < 2 || steps > TUNNEL_MAX_STEPS)
    return [];
  const route = [tileCenter(start.tileX, start.tileY)];
  let x = start.tileX,
    y = start.tileY;
  while (x !== end.tileX) {
    x += Math.sign(end.tileX - x);
    route.push(tileCenter(x, y));
  }
  while (y !== end.tileY) {
    y += Math.sign(end.tileY - y);
    route.push(tileCenter(x, y));
  }
  return route;
}

/** Entrance tiles are not underground blocks. */
export const tunnelCost = (route: readonly Point[]): number =>
  Math.max(0, route.length - 2) * TUNNEL_TILE_COST;
export const tunnelBuildTicks = (route: readonly Point[]): number =>
  Math.max(0, route.length - 2) * TUNNEL_BUILD_TICKS_PER_TILE;
export const tunnelLength = (route: readonly Point[]): number =>
  Math.max(0, route.length - 1) * TILE;

export function tunnelPoint(route: readonly Point[], progress: number): Point {
  const distance = Math.max(0, Math.min(tunnelLength(route), progress));
  const index = Math.min(route.length - 2, Math.floor(distance / TILE));
  const a = route[index]!,
    b = route[index + 1]!;
  const fraction = (distance - index * TILE) / TILE;
  return {
    x: Math.round(a.x + (b.x - a.x) * fraction),
    y: Math.round(a.y + (b.y - a.y) * fraction),
  };
}
