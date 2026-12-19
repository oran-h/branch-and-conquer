import type { Entity, GameCommand, GameState, PlayerId } from "@bac/shared";
import { DEFINITIONS } from "@bac/content";
import { buildCooldownRemaining, placementCheck } from "@bac/simulation";
import { TILE } from "@bac/shared";

/** It builds one only after this tick: the opening is for the army. */
export const EXTRACTOR_FROM_TICK = 3600;
/** Credits it keeps beyond the extractor's price, for reinforcements. */
const RESERVE = 200;

/**
 * The opponent's Crystal Extractor (#350): at most one, once its economy
 * and army are running (two Harvesters, six fighters, after the opening),
 * with credits to spare, and only when it is not building something else.
 * It takes the field nearest its headquarters that has a legal site, using
 * the player's own placement rules, so every command it issues is accepted.
 */
export function planExtractor(
  seen: Readonly<GameState>,
  playerId: PlayerId,
  hq: Entity,
  harvesters: number,
  fighters: number,
  credits: number,
  building: boolean,
): GameCommand[] {
  const cost = DEFINITIONS["crystal-extractor"].cost;
  if (
    building ||
    buildCooldownRemaining(seen, playerId) > 0 ||
    seen.tick < EXTRACTOR_FROM_TICK ||
    harvesters < 2 ||
    fighters < 6 ||
    credits < cost + RESERVE ||
    seen.entities.some(
      (e) => e.owner === playerId && e.kind === "crystal-extractor",
    )
  )
    return [];
  const reach = DEFINITIONS["crystal-extractor"].extractor!.rangeTiles;
  const fields = seen.map.deposits
    .filter((d) => !d.salvage && d.amount > 0)
    .sort(
      (a, b) =>
        Math.hypot(a.x - hq.x, a.y - hq.y) -
          Math.hypot(b.x - hq.x, b.y - hq.y) || a.id - b.id,
    );
  for (const field of fields) {
    const fx = Math.floor(field.x / TILE),
      fy = Math.floor(field.y / TILE);
    for (let dy = -reach; dy <= reach; dy++)
      for (let dx = -reach; dx <= reach; dx++) {
        const tileX = fx + dx,
          tileY = fy + dy;
        if (
          placementCheck(seen, playerId, "crystal-extractor", tileX, tileY, {
            includeQueued: true,
          }).ok
        )
          return [
            {
              playerId,
              tick: seen.tick,
              type: "build",
              buildingKind: "crystal-extractor",
              tileX,
              tileY,
            },
          ];
      }
  }
  return [];
}
