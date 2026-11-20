import { tileCenter } from "@bac/content";
import type { Entity, GameState, Order, Point } from "@bac/shared";
import { tileOf } from "../buildings/occupancy";
import { setOrder } from "../orders";
import { walkable } from "../pathfinding";
import { move } from "./movement";

type PatrolOrder = Extract<Order, { type: "patrol" }>;

function isWalkable(state: GameState, point: Point): boolean {
  const { tileX, tileY } = tileOf(point);
  return walkable(state, tileX, tileY);
}

export function advancePatrol(
  state: GameState,
  entity: Entity,
  order: PatrolOrder,
): void {
  if (
    !isWalkable(state, order.origin) ||
    !isWalkable(state, order.destination)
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
  } else if (!entity.path.length && entity.blockedTicks === 0) {
    setOrder(entity, { type: "idle" });
  }
}
