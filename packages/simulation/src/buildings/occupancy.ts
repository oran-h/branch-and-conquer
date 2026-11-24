import { TILE, type Entity, type GameState, type Point } from "@bac/shared";
import { FOOTPRINT, isBuildingKind } from "@bac/content";
import type { BuildingKind } from "@bac/shared";
import { indexedStructureAt } from "../spatial-index";
import { isAirborne } from "../targeting";

/** True for stationary entities that occupy tiles (headquarters, turrets, …). */
export function isBuilding(
  entity: Entity,
): entity is Entity & { kind: BuildingKind } {
  return isBuildingKind(entity.kind);
}

/** True for mobile units: everything that is not a building. */
export function isUnit(entity: Entity): boolean {
  return !isBuildingKind(entity.kind);
}

/**
 * Mobile units that are on the ground. Only these block each other, block
 * building sites and spawn exits, and trigger mines; aircraft pass over all of
 * it.
 */
export function isGroundUnit(entity: Entity): boolean {
  return isUnit(entity) && !entity.tunnel && !isAirborne(entity);
}

/** The tile containing an entity or a world point. */
export function tileOf(point: Point): { tileX: number; tileY: number } {
  return {
    tileX: Math.floor(point.x / TILE),
    tileY: Math.floor(point.y / TILE),
  };
}

/** Whether `building`'s square footprint, grown by `margin` tiles, covers a tile. */
export function footprintCovers(
  building: Entity & { kind: BuildingKind },
  x: number,
  y: number,
  margin = 0,
): boolean {
  const { tileX, tileY } = tileOf(building);
  const half = FOOTPRINT[building.kind] + margin;
  return Math.abs(tileX - x) <= half && Math.abs(tileY - y) <= half;
}

/**
 * Whether an entity stands on a tile: a unit on the tile it occupies, a
 * building anywhere in its footprint. Area effects (airstrikes, future
 * splash damage) use this so multi-tile buildings are hit on every tile.
 */
export function occupiesTile(entity: Entity, x: number, y: number): boolean {
  if (entity.tunnel) return false;
  if (isBuilding(entity)) return footprintCovers(entity, x, y);
  const tile = tileOf(entity);
  return tile.tileX === x && tile.tileY === y;
}

/**
 * The single source of truth for tiles blocked by structures. Pathfinding,
 * movement and placement all ask this, so new blocking features (walls,
 * gates, destructible routes) only need to extend this function.
 */
export function blockedByStructure(
  state: Readonly<GameState>,
  x: number,
  y: number,
): boolean {
  return (
    structureAt(state, x, y) !== undefined ||
    state.trenches.some((t) => t.tileX === x && t.tileY === y)
  );
}

export function structureAt(
  state: Readonly<GameState>,
  x: number,
  y: number,
): (Entity & { kind: BuildingKind }) | undefined {
  const indexed = indexedStructureAt(state as GameState, x, y);
  if (indexed !== undefined)
    return (indexed ?? undefined) as
      (Entity & { kind: BuildingKind }) | undefined;
  return state.entities.find(
    (entity): entity is Entity & { kind: BuildingKind } =>
      isBuilding(entity) && footprintCovers(entity, x, y),
  );
}
