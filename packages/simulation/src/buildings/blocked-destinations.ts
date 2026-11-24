import { tileCenter } from "@bac/content";
import type { Entity, GameState } from "@bac/shared";
import { setOrder } from "../orders";
import { findPathToNearest, walkable } from "../pathfinding";
import { isGroundUnit, tileOf } from "./occupancy";

type Tile = ReturnType<typeof tileOf>;
const edges = [
  [0, -1],
  [-1, 0],
  [1, 0],
  [0, 1],
] as const;

function travelOrder(unit: Entity) {
  const order = unit.order;
  return order.type === "move" || order.type === "attack-move" ? order : null;
}

/** Assign free edge tiles to movement orders aimed at a structure. */
export function redirectBlockedDestinations(
  state: GameState,
  footprint: Tile[],
  orderedUnits: Entity[] = state.entities,
): void {
  const key = ({ tileX, tileY }: Tile) => tileY * state.map.width + tileX;
  const blocked = new Set(footprint.map(key));
  // Only ground units are redirected or take up edge tiles: an aircraft can
  // hover over a structure, so its orders are never moved.
  const units = state.entities.filter(
    (unit) => unit.health > 0 && isGroundUnit(unit),
  );
  const affected = orderedUnits.filter((unit) => {
    if (unit.health <= 0 || !isGroundUnit(unit)) return false;
    const order = travelOrder(unit);
    return order && blocked.has(key(tileOf(order.destination)));
  });
  if (!affected.length) return;

  const adjacent = new Map<number, Tile>();
  for (const { tileX, tileY } of footprint)
    for (const [dx, dy] of edges) {
      const tile = { tileX: tileX + dx, tileY: tileY + dy };
      if (walkable(state, tile.tileX, tile.tileY))
        adjacent.set(key(tile), tile);
    }
  const candidates = [...adjacent].sort(([a], [b]) => a - b);
  const reserved = new Set<number>();
  for (const unit of units) {
    const order = travelOrder(unit);
    if (order) reserved.add(key(tileOf(order.destination)));
  }

  // Stable unit order, reservations and the search's own deterministic
  // tie-breaking give groups distinct slots and reproduce the same
  // destination after restoring a snapshot.
  for (const unit of affected.sort((a, b) => a.id - b.id)) {
    const order = travelOrder(unit)!;
    const occupied = new Set(
      units
        .filter((other) => other !== unit)
        .map((other) => key(tileOf(other))),
    );
    // One search to the nearest free edge tile, not one per tile (#345).
    const free = candidates
      .map(([index]) => index)
      .filter((index) => !occupied.has(index) && !reserved.has(index));
    const end = findPathToNearest(state, unit, free, occupied).at(-1);
    const closest = end && adjacent.get(key(tileOf(end)));
    if (closest) {
      reserved.add(key(closest));
      setOrder(unit, {
        type: order.type,
        destination: tileCenter(closest.tileX, closest.tileY),
      });
    } else setOrder(unit, { type: "idle" });
  }
}
