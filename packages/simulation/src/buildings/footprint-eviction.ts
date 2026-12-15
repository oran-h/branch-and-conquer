import { DEFINITIONS, domainOf, tileCenter } from "@bac/content";
import type { Entity, GameState, Point } from "@bac/shared";
import { distance } from "../geometry";
import { canStand, mirroredFor } from "../pathfinding";
import { tileElevation } from "../topography";
import { relocateEntity } from "../spatial-index";
import { isGroundUnit, tileOf } from "./occupancy";

type Tile = { tileX: number; tileY: number };

/**
 * Moves ground units standing inside a newly placed structure to the nearest
 * free tile they can stand on (#828). Call it after the structure exists, so
 * its own footprint already counts as blocked.
 *
 * Only units the builder could not see can be there: remote sites (Refinery,
 * Port, Tunnel Entrance) skip hidden enemy units so a refused build cannot
 * reveal them. The move is silent for the same reason: no event, camouflage
 * stays, and the unit keeps its order and just plans a new route.
 *
 * Units are moved one at a time and each new position is written to the
 * entity at once, so a unit moved earlier in this call counts as occupying
 * its new tile for the next one. A unit with no free tile anywhere on the
 * map stays where it is.
 */
export function evictFromFootprint(state: GameState, tiles: Tile[]): void {
  const key = ({ tileX, tileY }: Tile) => tileY * state.map.width + tileX;
  const blocked = new Set(tiles.map(key));
  for (const unit of state.entities) {
    if (unit.health <= 0 || !isGroundUnit(unit)) continue;
    if (!blocked.has(key(tileOf(unit)))) continue;
    const spot = freeSpotNear(state, unit);
    if (!spot) continue;
    unit.x = spot.x;
    unit.y = spot.y;
    relocateEntity(state, unit);
    // A weapon that needs setting up (#253) sets up again after being moved.
    if (DEFINITIONS[unit.kind].setupTicks) unit.movedAt = state.tick;
    if (unit.movement) {
      unit.movement.path = [];
      unit.movement.pathGoal = "";
    }
  }
}

/**
 * The centre of the nearest tile `unit` can stand on with no other living
 * ground unit of its domain closer than their two body radii. Tiles on the
 * unit's own elevation win over nearer tiles on another level, so it is not
 * put on high ground it could not walk to. Rings around the unit's tile are
 * searched outward; within a ring the nearest tile wins and equally near
 * tiles are decided in row-major order, reversed for the second player
 * (#343), like `nearestWalkable`.
 */
function freeSpotNear(state: GameState, unit: Entity): Point | null {
  const domain = domainOf(unit.kind);
  const flip = mirroredFor(unit) ? -1 : 1;
  const { tileX: x, tileY: y } = tileOf(unit);
  const level = tileElevation(state, x, y);
  // The nearest standable free tile on another level, used only when the
  // unit's own level has none.
  let otherLevel: Point | null = null;
  const maxRadius = Math.max(state.map.width, state.map.height);
  for (let radius = 1; radius <= maxRadius; radius++) {
    const best: (Point | null)[] = [null, null];
    const bestDistSq = [Infinity, Infinity];
    for (let sy = -radius; sy <= radius; sy++) {
      for (let sx = -radius; sx <= radius; sx++) {
        if (Math.max(Math.abs(sx), Math.abs(sy)) !== radius) continue;
        const dx = flip * sx,
          dy = flip * sy;
        const distSq = dx * dx + dy * dy;
        const slot = tileElevation(state, x + dx, y + dy) === level ? 0 : 1;
        if (distSq >= bestDistSq[slot]!) continue;
        if (!canStand(state, domain, x + dx, y + dy, unit)) continue;
        const point = tileCenter(x + dx, y + dy);
        if (!bodyRoomAt(state, unit, point)) continue;
        bestDistSq[slot] = distSq;
        best[slot] = point;
      }
    }
    if (best[0]) return best[0];
    otherLevel ??= best[1] ?? null;
  }
  return otherLevel;
}

/** Whether no other living ground unit of `unit`'s domain overlaps `point`. */
function bodyRoomAt(state: GameState, unit: Entity, point: Point): boolean {
  const domain = domainOf(unit.kind);
  const radius = DEFINITIONS[unit.kind].radius;
  return !state.entities.some(
    (other) =>
      other.id !== unit.id &&
      other.health > 0 &&
      isGroundUnit(other) &&
      domainOf(other.kind) === domain &&
      distance(point, other) < radius + DEFINITIONS[other.kind].radius,
  );
}
