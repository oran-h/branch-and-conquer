import { TILE, type Entity, type GameState, type Point } from "@bac/shared";
import { DEFINITIONS, rallyCategoryOf } from "@bac/content";
import { distance } from "../geometry";
import { findPath, walkable } from "../pathfinding";
import { isGroundUnit } from "../buildings/occupancy";
import { ARRIVAL_DISTANCE } from "./movement";
import { productionExits } from "./production-exits";

/**
 * Where `unit` gathers: its category's rally point when the headquarters has
 * one (#544), otherwise the default rally point.
 */
export function rallyPointFor(hq: Entity, unit: Entity): Point {
  const category = rallyCategoryOf(unit.kind);
  return (category && hq.rallyOverrides?.[category]) || hq.rally;
}

/** Nearby 3-by-3 groups, with a tile-wide passage between groups. */
function formationSlots(state: GameState, hq: Entity, unit: Entity): Point[] {
  const origin = { ...rallyPointFor(hq, unit) };
  const facing = hq.owner === 0 ? 1 : -1;
  const exits = productionExits(hq);
  const clearance = DEFINITIONS[unit.kind].radius * 2 + ARRIVAL_DISTANCE;
  // Start the first full row beyond the exits when the flag sits among them.
  while (exits.some((exit) => distance(exit, origin) < clearance))
    origin.x += facing * TILE;
  const column = Math.floor(origin.x / TILE),
    row = Math.floor(origin.y / TILE);
  const slots: {
    point: Point;
    blockX: number;
    blockY: number;
    dx: number;
    dy: number;
  }[] = [];
  for (let y = 0; y < state.map.height; y++)
    for (let x = 0; x < state.map.width; x++) {
      const dx = (x - column) * facing,
        dy = (y - row) * facing;
      const blockX = Math.floor(dx / 4),
        blockY = Math.floor((dy + 1) / 4);
      if (dx - blockX * 4 === 3 || dy + 1 - blockY * 4 === 3) continue;
      slots.push({
        point: {
          x: origin.x + (x - column) * TILE,
          y: origin.y + (y - row) * TILE,
        },
        blockX,
        blockY,
        dx,
        dy,
      });
    }
  slots.sort(
    (a, b) =>
      Math.max(Math.abs(a.blockX), Math.abs(a.blockY)) -
        Math.max(Math.abs(b.blockX), Math.abs(b.blockY)) ||
      Math.abs(a.blockX) +
        Math.abs(a.blockY) -
        Math.abs(b.blockX) -
        Math.abs(b.blockY) ||
      b.blockX - a.blockX ||
      b.blockY - a.blockY ||
      Math.abs(a.dy - a.blockY * 4) - Math.abs(b.dy - b.blockY * 4) ||
      b.dy - a.dy ||
      a.dx - b.dx,
  );
  return slots.map((slot) => slot.point);
}

/** Derive reservations from live orders; no extra state needs serialization. */
export function rallyPosition(
  state: GameState,
  hq: Entity,
  unit: Entity,
): Point {
  const others = state.entities.filter(
    (e) =>
      e.id !== unit.id &&
      !e.tunnel &&
      (isGroundUnit(e) || e.kind === unit.kind) &&
      e.health > 0,
  );
  const exits = productionExits(hq);
  const radius = DEFINITIONS[unit.kind].radius;
  for (const slot of formationSlots(state, hq, unit)) {
    // Passing the unit lets infantry take slots in their own trenches (#506).
    if (
      !walkable(
        state,
        Math.floor(slot.x / TILE),
        Math.floor(slot.y / TILE),
        unit,
      )
    )
      continue;
    // Leave space for the next recruit even if this one stops short of its slot.
    if (
      exits.some((exit) => distance(exit, slot) < radius * 2 + ARRIVAL_DISTANCE)
    )
      continue;
    const occupied = others.some((other) => {
      const clearance =
        radius + DEFINITIONS[other.kind].radius + ARRIVAL_DISTANCE;
      const order = other.order;
      return (
        distance(other, slot) < clearance ||
        (other.owner === unit.owner &&
          (order.type === "move" || order.type === "attack-move") &&
          distance(order.destination, slot) < clearance)
      );
    });
    if (!occupied && findPath(state, unit, slot).length) return slot;
  }
  return { x: unit.x, y: unit.y };
}
