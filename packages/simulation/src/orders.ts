import type { Entity, Order, QueuedOrder } from "@bac/shared";

/** Maximum queued movement waypoints retained per unit. */
export const MAX_WAYPOINTS = 8;

/** Clears a unit's last-attacker memory when it accepts a new player/AI order (#273, #1044). */
export function forgetLastAttacker(entity: Entity): void {
  entity.lastAttackerId = null;
  entity.lastAttackedTick = -1;
}

export function setOrder(
  entity: Entity,
  order: Order,
  clearWaypoints = true,
): void {
  delete entity.ambush;
  entity.order = order;
  delete entity.scoutNavigation;
  delete entity.passageMove;
  if (entity.movement) {
    entity.movement.path = [];
    entity.movement.pathGoal = "";
    entity.movement.blockedTicks = 0;
  }
  delete entity.crowdStall;
  entity.clearProgress = 0;
  delete entity.guardPost;
  // Any order replacement cancels return-to-post after retaliation (#843).
  delete entity.retaliationPost;
  if (clearWaypoints) entity.waypoints = [];
}

/** Appends a queued move/attack-move waypoint when the unit is already moving, or starts it immediately. */
export function queueWaypoint(entity: Entity, waypoint: QueuedOrder): void {
  if (entity.order.type === "move" || entity.order.type === "attack-move") {
    entity.waypoints ??= [];
    if (entity.waypoints.length < MAX_WAYPOINTS)
      entity.waypoints.push(waypoint);
    return;
  }
  setOrder(entity, waypoint);
}

/** Advances to the next queued waypoint after reaching a movement target, or goes idle. */
export function advanceMoveOrder(entity: Entity): void {
  const next = entity.waypoints?.shift();
  if (next) setOrder(entity, next, false);
  else setOrder(entity, { type: "idle" });
}
