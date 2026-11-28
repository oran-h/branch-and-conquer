import type { Entity, GameState, PlayerId } from "@bac/shared";
import { isBuilding, tileOf } from "../buildings/occupancy";
import { constructionRefund } from "../buildings/construction";
import { repairRefund } from "../buildings/repair";
import { defaultRally } from "../entities";
import { productionRefund } from "./production";
import { territoryOwner } from "./territory";

/** Shared tunnel entrances retain their pair owner and paid route. */
export function isCapturable(entity: Entity): boolean {
  return (
    isBuilding(entity) &&
    entity.kind !== "headquarters" &&
    entity.kind !== "tunnel-entrance" &&
    entity.health > 0
  );
}

/**
 * Hands a completed building to `owner` (#365 phase 2, #142). It keeps its
 * id, health and shield. A running repair is cancelled and refunded to the
 * previous owner, with the health already restored kept; a production queue
 * is cancelled by the existing rule, each item's unbuilt share going back to
 * the previous owner and nothing handed over; the rally point and facing
 * become the new owner's. Shared by territory capture and the Engineer, so
 * a building changes hands one way only.
 */
export function transferBuilding(
  state: GameState,
  building: Entity,
  owner: PlayerId,
): void {
  const previous = building.owner;
  state.players[previous].credits += repairRefund(building);
  building.repair = null;
  building.nextRepairTick = 0;
  for (const item of building.queue)
    state.players[previous].credits += productionRefund(item);
  building.queue = [];
  building.rally = defaultRally(owner);
  building.owner = owner;
  building.facing = owner === 0 ? 0 : Math.PI;
}

/**
 * Hands every capturable building whose centre tile is one of the `flipped`
 * tiles (row-major indices that just changed owner) to the new owner of that
 * tile. A building keeps its id, health and shield (#365 phase 2). Called by
 * `updateTerritory` right after it flips tiles, so the transfer happens in
 * the same update, never later and never for ground that did not just flip.
 */
export function captureBuildings(
  state: GameState,
  flipped: readonly number[],
): void {
  if (flipped.length === 0) return;
  const tiles = new Set(flipped);
  const cancelled = new Set<Entity>();
  for (const building of state.entities) {
    if (!isCapturable(building)) continue;
    const { tileX, tileY } = tileOf(building);
    if (!tiles.has(tileY * state.map.width + tileX)) continue;
    const holder = territoryOwner(state, tileX, tileY);
    if (holder === null || holder === building.owner) continue;
    // Construction in progress is cancelled like `cancel-build`: the site
    // goes and the unbuilt share returns to the previous owner.
    if (building.construction > 0) {
      state.players[building.owner].credits += constructionRefund(building);
      cancelled.add(building);
      continue;
    }
    transferBuilding(state, building, holder);
  }
  if (cancelled.size > 0)
    state.entities = state.entities.filter((e) => !cancelled.has(e));
}
