import {
  TILE,
  type Entity,
  type GameState,
  type Point,
  type ResourceDeposit,
} from "@bac/shared";
import { FOOTPRINT, isBuildingKind } from "@bac/content";
import type { BuildingKind } from "@bac/shared";
import { isAirborne } from "../targeting";
import { garrisonAt } from "../garrisons/state";
import { spatialIndexFor } from "../spatial-index";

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
    garrisonAt(state, x, y) !== undefined ||
    state.trenches.some((t) => t.tileX === x && t.tileY === y)
  );
}

/**
 * The crystal deposit with crystals left on a tile, if any. Such a tile is
 * solid (#288): units walk around it and mine from beside it, and nothing is
 * built on it. An exhausted deposit can be walked over and built on.
 */
export function depositAt(
  state: Readonly<GameState>,
  x: number,
  y: number,
): ResourceDeposit | undefined {
  return state.map.deposits.find(
    (d) =>
      d.amount > 0 &&
      Math.floor(d.x / TILE) === x &&
      Math.floor(d.y / TILE) === y,
  );
}

export function structureAt(
  state: Readonly<GameState>,
  x: number,
  y: number,
): (Entity & { kind: BuildingKind }) | undefined {
  const index = spatialIndexFor(state);
  if (index) {
    if (x < 0 || y < 0 || x >= index.width || y >= index.height)
      return undefined;
    return index.buildingGrid[y * index.width + x];
  }
  return state.entities.find(
    (entity): entity is Entity & { kind: BuildingKind } =>
      isBuilding(entity) && footprintCovers(entity, x, y),
  );
}
