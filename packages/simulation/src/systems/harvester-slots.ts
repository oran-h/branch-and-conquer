import { TILE, type Entity, type GameState, type Point } from "@bac/shared";
import { DEFINITIONS, isHarvester } from "@bac/content";
import { canMine } from "./harvest-target";

/** Map tile index for a world point. */
export function tileIndex(state: Pick<GameState, "map">, point: Point): number {
  return (
    Math.floor(point.y / TILE) * state.map.width + Math.floor(point.x / TILE)
  );
}

function friendlyHarvesters(
  state: GameState,
  entity: Entity,
): readonly Entity[] {
  return state.entities.filter(
    (e) =>
      e.id !== entity.id &&
      e.owner === entity.owner &&
      e.health > 0 &&
      isHarvester(e.kind),
  );
}

/** True when two Harvester bodies overlap (open disks), including across a tile edge. */
export function harvesterBodiesOverlap(
  a: Pick<Entity, "kind" | "x" | "y">,
  b: Pick<Entity, "kind" | "x" | "y">,
): boolean {
  const reach = DEFINITIONS[a.kind].radius + DEFINITIONS[b.kind].radius;
  return Math.hypot(a.x - b.x, a.y - b.y) < reach;
}

/** Parked stand: no active path, so pass-through movers are ignored. */
export function parkedStand(entity: Entity): boolean {
  return !entity.movement?.path.length;
}

/**
 * Lower-id parked friendly Harvester whose body overlaps this unit
 * (#908 depleted unload / apron nest). Only the blocker must be parked so a
 * yielding mover can keep its separation path; pass-through movers that are
 * themselves en route still count as non-blocking (#226).
 */
export function stackedParkedBody(
  state: GameState,
  entity: Entity,
): Entity | undefined {
  return friendlyHarvesters(state, entity).find(
    (e) =>
      e.id < entity.id && parkedStand(e) && harvesterBodiesOverlap(entity, e),
  );
}

/** Tiles held by other parked friendly Harvesters (apron / idle stands). */
export function claimedParkedTiles(
  state: GameState,
  entity: Entity,
): Set<number> {
  const claimed = new Set<number>();
  for (const other of friendlyHarvesters(state, entity)) {
    if (parkedStand(other)) claimed.add(tileIndex(state, other));
  }
  return claimed;
}

/**
 * Mining sides occupied by other friendly Harvesters that are already on a
 * canMine stand (#908). Only parked/mining stands count — not path ends —
 * so approaching units may still cross (pass-through) and do not over-reserve
 * every approach tile. On arrival, `stackedOnMiningTile` yields the shared
 * side to the lower id.
 */
export function claimedMiningTiles(
  state: GameState,
  entity: Entity,
  deposit: Point,
): Set<number> {
  const claimed = new Set<number>();
  for (const other of friendlyHarvesters(state, entity)) {
    if (canMine(other, deposit)) claimed.add(tileIndex(state, other));
  }
  return claimed;
}

/**
 * Whether `point`'s tile is already taken as a mining stand for this deposit.
 */
export function miningTileTaken(
  claimed: ReadonlySet<number>,
  state: Pick<GameState, "map">,
  point: Point,
): boolean {
  return claimed.has(tileIndex(state, point));
}

/**
 * Lower-id friendly Harvester that owns this mining stand: same tile, or a
 * parked neighbour whose body overlaps this unit's (pair radii), including
 * across a tile boundary (#908). Movers may still pass through a working
 * miner (#226); only parked stands force the yield.
 */
export function stackedOnMiningTile(
  state: GameState,
  entity: Entity,
  deposit: Point,
): Entity | undefined {
  if (!canMine(entity, deposit)) return undefined;
  const here = tileIndex(state, entity);
  return friendlyHarvesters(state, entity).find((e) => {
    if (e.id >= entity.id || !canMine(e, deposit)) return false;
    if (tileIndex(state, e) === here) return true;
    return parkedStand(e) && harvesterBodiesOverlap(entity, e);
  });
}

function returningCargo(entity: Entity): boolean {
  if (entity.cargo > 0) return true;
  const order = entity.order;
  return (
    (order.type === "harvest" || order.type === "return-cargo") &&
    order.delivery !== undefined
  );
}

/**
 * Unload tiles reserved by other friendly Harvesters that are actually
 * returning cargo (#908): their committed delivery destination, and their
 * current tile once they are on that trip. Empty miners near HQ are ignored
 * so home-field stands inside the HQ apron do not starve unload planning.
 */
export function claimedUnloadTiles(
  state: GameState,
  entity: Entity,
): Set<number> {
  const claimed = new Set<number>();
  for (const other of friendlyHarvesters(state, entity)) {
    if (!returningCargo(other)) continue;
    claimed.add(tileIndex(state, other));
    const order = other.order;
    if (
      (order.type === "harvest" || order.type === "return-cargo") &&
      order.delivery
    )
      claimed.add(tileIndex(state, order.delivery.destination));
  }
  return claimed;
}
