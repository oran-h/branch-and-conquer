import type { DamageObserver } from "../entities";
import { TILE, type Entity, type GameState } from "@bac/shared";
import { applyDamage, escortTarget } from "../entities";
import { DEFINITIONS } from "@bac/content";
import { distance } from "../geometry";
import { event } from "../events";
import { advanceMoveOrder, setOrder } from "../orders";
import { move } from "./movement";
import { releaseHealPulse, treatWounded } from "./healing";
import { shotDamage } from "../damage";
import { entitiesNear, MAX_RADIUS } from "../spatial-index";

export function inRange(
  entity: Entity,
  target: Entity,
  range: number,
): boolean {
  return distance(entity, target) <= range + DEFINITIONS[target.kind].radius;
}

export function nearestEnemy(
  state: GameState,
  entity: Entity,
  range: number,
): Entity | undefined {
  // inRange allows the target's radius, so search out to the largest radius.
  const nearby =
    entitiesNear(state, entity.x, entity.y, range + MAX_RADIUS) ??
    state.entities;
  return nearby
    .filter(
      (e) =>
        e.owner !== entity.owner && e.health > 0 && inRange(entity, e, range),
    )
    .sort(
      (a, b) => distance(a, entity) - distance(b, entity) || a.id - b.id,
    )[0];
}

/** Apply the shot and record the shield response before another attacker can fire. */
export function fireShot(
  state: GameState,
  attacker: Entity,
  target: Entity,
  observer?: DamageObserver,
): void {
  const def = DEFINITIONS[attacker.kind];
  const shield = target.shield;
  applyDamage(target, shotDamage(state, attacker, target), observer);
  attacker.nextAttack = state.tick + def.cooldown;
  event(state, "shot", attacker, target, {
    shooterKind: attacker.kind,
    targetId: target.id,
    targetKind: target.kind,
    shield:
      shield === target.shield
        ? "none"
        : target.shield > 0
          ? "absorbed"
          : "broken",
  });
}

export function updateCombatUnit(
  state: GameState,
  entity: Entity,
  observer?: DamageObserver,
): void {
  const def = DEFINITIONS[entity.kind];
  let target: Entity | undefined;
  if (entity.order.type === "escort") {
    const harvester = escortTarget(state, entity.owner, entity.order.targetId);
    if (!harvester) {
      setOrder(entity, { type: "idle" });
      return;
    }
    // Leave room to turn at the deposit and headquarters. Regroup before firing.
    if (distance(entity, harvester) > 2 * TILE) {
      move(state, entity, harvester);
      return;
    }
    target = nearestEnemy(state, entity, def.range);
  } else if (entity.order.type === "attack") {
    target = state.entities.find(
      (e) =>
        entity.order.type === "attack" &&
        e.id === entity.order.targetId &&
        e.owner !== entity.owner &&
        e.health > 0,
    );
    if (!target) setOrder(entity, { type: "idle" });
  } else if (entity.order.type !== "move")
    target = nearestEnemy(
      state,
      entity,
      def.range + (entity.order.type === "attack-move" ? 2000 : 0),
    );
  if (target) {
    if (inRange(entity, target, def.range)) {
      entity.facing = Math.atan2(target.y - entity.y, target.x - entity.x);
      if (entity.nextAttack <= state.tick) {
        fireShot(state, entity, target, observer);
        releaseHealPulse(state, entity);
      }
    } else move(state, entity, target);
  } else {
    treatWounded(state, entity);
    if (entity.order.type === "move" || entity.order.type === "attack-move") {
      if (move(state, entity, entity.order.destination))
        advanceMoveOrder(entity);
    }
  }
}
