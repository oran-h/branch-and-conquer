import { TILE, type Entity, type GameState, type Point } from "@bac/shared";
import { DEFINITIONS } from "@bac/content";
import { distance } from "../geometry";
import { findPath, walkable } from "../pathfinding";
import { isGroundUnit } from "../buildings/occupancy";

export const ARRIVAL_DISTANCE = 160;

export function occupiedTiles(state: GameState, entity: Entity): Set<number> {
  return new Set(
    state.entities
      .filter((e) => e.id !== entity.id && isGroundUnit(e))
      .map(
        (e) =>
          Math.floor(e.y / TILE) * state.map.width + Math.floor(e.x / TILE),
      ),
  );
}

export function move(
  state: GameState,
  entity: Entity,
  destination: Point,
): boolean {
  if (distance(entity, destination) < ARRIVAL_DISTANCE) {
    entity.path = [];
    return true;
  }
  const goal = `${Math.floor(destination.x / TILE)},${Math.floor(destination.y / TILE)}`;
  if (
    entity.pathGoal !== goal ||
    entity.path.length === 0 ||
    entity.blockedTicks >= 20
  ) {
    entity.path = findPath(
      state,
      entity,
      destination,
      entity.blockedTicks >= 20 ? occupiedTiles(state, entity) : undefined,
    );
    entity.pathGoal = goal;
    if (entity.blockedTicks >= 20 && entity.path.length === 0)
      entity.path = findPath(state, entity, destination);
    entity.blockedTicks = 0;
  }
  let target = entity.path[0];
  if (!target) return false;
  if (
    entity.path.length === 1 &&
    walkable(
      state,
      Math.floor(destination.x / TILE),
      Math.floor(destination.y / TILE),
    )
  )
    target = destination;
  if (advanceWaypoint(state, entity, target)) entity.path.shift();
  return distance(entity, destination) < ARRIVAL_DISTANCE;
}

/** Moves along a single waypoint; a restricted route can disable off-path sidesteps. */
export function advanceWaypoint(
  state: GameState,
  entity: Entity,
  target: Point,
  canEnterTile?: (x: number, y: number) => boolean,
): boolean {
  if (canEnterTile && distance(entity, target) < ARRIVAL_DISTANCE) return true;
  const length = distance(entity, target);
  const speed = Math.min(DEFINITIONS[entity.kind].speed, length);
  const dx = Math.round(((target.x - entity.x) / Math.max(length, 1)) * speed);
  const dy = Math.round(((target.y - entity.y) / Math.max(length, 1)) * speed);
  const canOccupy = (x: number, y: number): boolean => {
    const tileX = Math.floor(x / TILE),
      tileY = Math.floor(y / TILE);
    if (
      !walkable(state, tileX, tileY) ||
      (canEnterTile && !canEnterTile(tileX, tileY))
    )
      return false;
    return !state.entities.some(
      (e) =>
        e.id !== entity.id &&
        isGroundUnit(e) &&
        Math.hypot(e.x - x, e.y - y) <
          DEFINITIONS[e.kind].radius + DEFINITIONS[entity.kind].radius,
    );
  };
  let chosen: Point | null = null;
  if (canOccupy(entity.x + dx, entity.y + dy))
    chosen = { x: entity.x + dx, y: entity.y + dy };
  else {
    entity.blockedTicks++;
    if (canEnterTile) return false;
    // Deterministic sidesteps and backoff let head-on traffic yield without physics timing.
    const sign = entity.id % 2 === 0 ? 1 : -1;
    const offsets = [
      [-dy * sign, dx * sign],
      [dy * sign, -dx * sign],
      [-dx, -dy],
    ];
    for (const [ox, oy] of offsets) {
      if (canOccupy(entity.x + ox!, entity.y + oy!)) {
        chosen = { x: entity.x + ox!, y: entity.y + oy! };
        break;
      }
    }
  }
  if (chosen) {
    entity.facing = Math.atan2(chosen.y - entity.y, chosen.x - entity.x);
    entity.x = chosen.x;
    entity.y = chosen.y;
  }
  return distance(entity, target) < ARRIVAL_DISTANCE;
}
