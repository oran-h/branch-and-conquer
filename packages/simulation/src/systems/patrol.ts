import { domainOf, tileCenter } from "@bac/content";
import type { Entity, GameState, Order, Point } from "@bac/shared";
import { tileOf } from "../buildings/occupancy";
import { setOrder } from "../orders";
import { canStand } from "../pathfinding";
import { isAirborne } from "../targeting";
import { move } from "./movement";

type PatrolOrder = Extract<Order, { type: "patrol" }>;

/**
 * Whether the unit can stand at a patrol end (a ship needs water). The unit is
 * passed as the mover so friendly infantry may use their own trenches (#494).
 */
function isWalkable(state: GameState, entity: Entity, point: Point): boolean {
  const { tileX, tileY } = tileOf(point);
  return canStand(state, domainOf(entity.kind), tileX, tileY, entity);
}

export function advancePatrol(
  state: GameState,
  entity: Entity,
  order: PatrolOrder,
): void {
  // A flyer patrols over anything, so a rock or building endpoint is fine; a
  // ground unit's patrol ends when an endpoint is no longer walkable.
  const flies = isAirborne(entity);
  if (
    !flies &&
    (!isWalkable(state, entity, order.origin) ||
      !isWalkable(state, entity, order.destination))
  ) {
    setOrder(entity, { type: "idle" });
    return;
  }
  const endpoint = order.returning ? order.origin : order.destination;
  const goal = tileOf(endpoint);
  // Aim inside the tile so movement's arrival tolerance cannot stop at its edge.
  move(state, entity, tileCenter(goal.tileX, goal.tileY));
  const current = tileOf(entity);
  // Treat entering the endpoint tile as arrival so a squad can turn without
  // queueing for the same exact point.
  if (current.tileX === goal.tileX && current.tileY === goal.tileY) {
    setOrder(entity, { ...order, returning: !order.returning });
  } else if (
    !flies &&
    entity.movement &&
    !entity.movement.path.length &&
    entity.movement.blockedTicks === 0
  ) {
    // No route left. A flyer never has a path, so this never ends its patrol.
    setOrder(entity, { type: "idle" });
  }
}
