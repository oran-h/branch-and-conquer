import type { Entity, GameState, PlayerId, Point } from "@bac/shared";
import {
  ANTI_TANK_DRONE_IMPACT_FRACTION,
  DEFINITIONS,
  DRONE_INFANTRY_IMPACT,
  isDroneTarget,
  isInfantry,
} from "@bac/content";
import { tileOf } from "../buildings/occupancy";
import { event } from "../events";
import { applyDamage, type DamageObserver } from "../entities";
import { distance } from "../geometry";
import { canObserve } from "../observation";
import { advanceMoveOrder, setOrder } from "../orders";
import { relocated } from "../spatial-index";
import { canTarget } from "../targeting";

const drone = DEFINITIONS["anti-tank-drone"];

function fly(state: GameState, entity: Entity, destination: Point): void {
  const remaining = distance(entity, destination);
  if (remaining === 0) return;
  const fraction = Math.min(1, drone.speed / remaining);
  const dx = destination.x - entity.x;
  const dy = destination.y - entity.y;
  entity.facing = Math.atan2(dy, dx);
  const fromX = entity.x,
    fromY = entity.y;
  entity.x += Math.round(dx * fraction);
  entity.y += Math.round(dy * fraction);
  relocated(state, entity, fromX, fromY);
}

/** The target's tile and its eight neighbors, ordered from the point of impact. */
function infantryNeighbors(
  state: GameState,
  owner: PlayerId,
  target: Entity,
): Entity[] {
  const center = tileOf(target);
  const candidates: { entity: Entity; distanceSquared: number }[] = [];
  for (const entity of state.entities) {
    if (
      entity.id === target.id ||
      entity.owner !== target.owner ||
      entity.health <= 0 ||
      !isInfantry(entity.kind) ||
      !canTarget(target, entity) ||
      !canObserve(state, owner, entity)
    )
      continue;
    const { tileX, tileY } = tileOf(entity);
    if (
      Math.max(Math.abs(tileX - center.tileX), Math.abs(tileY - center.tileY)) >
      DRONE_INFANTRY_IMPACT.tileRadius
    )
      continue;
    candidates.push({
      entity,
      distanceSquared: (entity.x - target.x) ** 2 + (entity.y - target.y) ** 2,
    });
  }
  return candidates
    .sort(
      (a, b) =>
        a.distanceSquared - b.distanceSquared || a.entity.id - b.entity.id,
    )
    .slice(0, DRONE_INFANTRY_IMPACT.maxNeighbors)
    .map(({ entity }) => entity);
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
    fly(state, entity, order.destination);
    if (distance(entity, order.destination) === 0) advanceMoveOrder(entity);
    return;
  }
  if (order.type !== "attack") return;
  const target = state.entities.find(
    (e) =>
      e.id === order.targetId &&
      isDroneTarget(e.kind) &&
      e.owner !== entity.owner &&
      e.health > 0 &&
      canTarget(entity, e) &&
      canObserve(state, entity.owner, e),
  );
  if (!target) {
    setOrder(entity, { type: "idle" });
    return;
  }
  fly(state, entity, target);
  if (distance(entity, target) > drone.range + DEFINITIONS[target.kind].radius)
    return;

  const infantry = isInfantry(target.kind);
  const directFraction = infantry
    ? DRONE_INFANTRY_IMPACT.directFraction
    : ANTI_TANK_DRONE_IMPACT_FRACTION;
  applyDamage(target, Math.ceil(target.maxHealth * directFraction), observer);
  event(state, "drone-impact", entity, target);
  if (infantry) {
    for (const neighbor of infantryNeighbors(state, entity.owner, target)) {
      applyDamage(
        neighbor,
        Math.ceil(neighbor.maxHealth * DRONE_INFANTRY_IMPACT.splashFraction),
        observer,
      );
      event(state, "drone-splash-hit", entity, neighbor);
    }
  }
  entity.health = 0;
}
