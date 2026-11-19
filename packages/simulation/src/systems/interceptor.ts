import type { Entity, GameState, Point } from "@bac/shared";
import { ANTI_TANK_DRONE_IMPACT_FRACTION, DEFINITIONS } from "@bac/content";
import { applyDamage, type DamageObserver } from "../entities";
import { distance } from "../geometry";
import { canObserve } from "../observation";
import { advanceMoveOrder, setOrder } from "../orders";

const drone = DEFINITIONS["anti-tank-drone"];

function fly(entity: Entity, destination: Point): void {
  const remaining = distance(entity, destination);
  if (remaining === 0) return;
  const fraction = Math.min(1, drone.speed / remaining);
  const dx = destination.x - entity.x;
  const dy = destination.y - entity.y;
  entity.facing = Math.atan2(dy, dx);
  entity.x += Math.round(dx * fraction);
  entity.y += Math.round(dy * fraction);
}

export function updateInterceptor(
  state: GameState,
  entity: Entity,
  observer?: DamageObserver,
): void {
  const order = entity.order;
  if (order.type === "attack-move") {
    setOrder(entity, { type: "idle" });
    return;
  }
  if (order.type === "move") {
    fly(entity, order.destination);
    if (distance(entity, order.destination) === 0) advanceMoveOrder(entity);
    return;
  }
  if (order.type !== "attack") return;
  const target = state.entities.find(
    (e) =>
      e.id === order.targetId &&
      e.kind === "tank" &&
      e.owner !== entity.owner &&
      e.health > 0 &&
      canObserve(state, entity.owner, e),
  );
  if (!target) {
    setOrder(entity, { type: "idle" });
    return;
  }
  fly(entity, target);
  if (distance(entity, target) <= drone.range + DEFINITIONS.tank.radius) {
    applyDamage(
      target,
      Math.ceil(target.maxHealth * ANTI_TANK_DRONE_IMPACT_FRACTION),
      observer,
    );
    entity.health = 0;
  }
}
