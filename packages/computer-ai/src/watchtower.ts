import type { Entity, GameCommand, GameState, PlayerId } from "@bac/shared";
import { DEFINITIONS } from "@bac/content";
import { buildCooldownRemaining, placementCheck } from "@bac/simulation";
import { TILE } from "@bac/shared";

/** It builds one only after this tick: the opening is for the army. */
export const WATCHTOWER_FROM_TICK = 4000;
/** It looks for a site only this often, since each check costs a flood fill. */
const EVERY_TICKS = 100;
/** Credits it keeps beyond the tower's price, for reinforcements. */
const RESERVE = 200;
/** Sites it tries, nearest the enemy first. */
const CANDIDATES = 40;

/**
 * The opponent's Observation Tower (#351): at most one, once its economy and
 * army run (two Harvesters, six fighters, after the opening), with credits to
 * spare and nothing else under construction this tick. It looks every 100
 * ticks for a site on its own ground 4 to 10 tiles from its headquarters,
 * nearest the enemy first, and takes the first one the player's own
 * placement rules accept.
 */
export function planWatchtower(
  seen: Readonly<GameState>,
  playerId: PlayerId,
  hq: Entity,
  enemyHq: { x: number; y: number },
  harvesters: number,
  fighters: number,
  credits: number,
  building: boolean,
): GameCommand[] {
  if (
    building ||
    buildCooldownRemaining(seen, playerId) > 0 ||
    seen.tick < WATCHTOWER_FROM_TICK ||
    seen.tick % EVERY_TICKS !== 0 ||
    harvesters < 2 ||
    fighters < 6 ||
    credits < DEFINITIONS["observation-tower"].cost + RESERVE ||
    seen.entities.some(
      (e) => e.owner === playerId && e.kind === "observation-tower",
    )
  )
    return [];
  const hx = Math.floor(hq.x / TILE),
    hy = Math.floor(hq.y / TILE);
  const ex = Math.floor(enemyHq.x / TILE),
    ey = Math.floor(enemyHq.y / TILE);
  const sites: { x: number; y: number; toward: number }[] = [];
  for (let dy = -10; dy <= 10; dy++)
    for (let dx = -10; dx <= 10; dx++) {
      const ring = Math.max(Math.abs(dx), Math.abs(dy));
      if (ring < 4) continue;
      const x = hx + dx,
        y = hy + dy;
      // Only its own ground can take a building (#365): a cheap filter
      // before the full placement check.
      if (
        x < 0 ||
        y < 0 ||
        x >= seen.map.width ||
        y >= seen.map.height ||
        seen.territory?.owner[y * seen.map.width + x] !== playerId
      )
        continue;
      sites.push({ x, y, toward: (x - ex) ** 2 + (y - ey) ** 2 });
    }
  sites.sort((a, b) => a.toward - b.toward || a.y - b.y || a.x - b.x);
  for (const { x, y } of sites.slice(0, CANDIDATES))
    if (
      placementCheck(seen, playerId, "observation-tower", x, y, {
        includeQueued: true,
      }).ok
    )
      return [
        {
          playerId,
          tick: seen.tick,
          type: "build",
          buildingKind: "observation-tower",
          tileX: x,
          tileY: y,
        },
      ];
  return [];
}
