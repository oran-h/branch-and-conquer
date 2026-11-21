import type { DamageObserver } from "../entities";
import { TILE, type Entity, type GameState, type Point } from "@bac/shared";
import { applyDamage, escortTarget } from "../entities";
import { DEFINITIONS, SPLASH } from "@bac/content";
import { distance } from "../geometry";
import { event } from "../events";
import { advanceMoveOrder, setOrder } from "../orders";
import { canTarget, isAirborne } from "../targeting";
import { move, moveIntoArea } from "./movement";
import { advancePatrol } from "./patrol";
import { canObserve } from "../observation";
import { releaseHealPulse, treatWounded } from "./healing";
import { explode } from "./splash";
import { effectiveAttackDamage, effectiveAttackRange } from "../topography";
import { spotted } from "./siege";
import { shotDamage } from "../damage";
import { entitiesNear, MAX_RADIUS, MAX_RANGE_BONUS } from "../spatial-index";

export function inRange(entity: Point, target: Entity, range: number): boolean {
  return distance(entity, target) <= range + DEFINITIONS[target.kind].radius;
}

/**
 * The nearest living enemy within `range` that `entity`'s owner can observe
 * (for a weapon that needs a spotter, that its side currently sees).
 * Units and defenses never acquire an enemy on unexplored ground, so automatic
 * targeting cannot reveal or follow what the shroud hides.
 */
export function nearestEnemy(
  state: GameState,
  entity: Entity,
  range: number,
): Entity | undefined {
  const weapon = DEFINITIONS[entity.kind].range;
  // inRange allows the target's radius, and terrain can lengthen the range,
  // so search out to the largest of both.
  const nearby =
    entitiesNear(
      state,
      entity.x,
      entity.y,
      range + MAX_RANGE_BONUS + MAX_RADIUS,
    ) ?? state.entities;
  return nearby
    .filter(
      (e) =>
        e.owner !== entity.owner &&
        e.health > 0 &&
        canTarget(entity, e) &&
        inRange(entity, e, effectiveAttackRange(state, entity, e, range)) &&
        canObserve(state, entity.owner, e) &&
        (!DEFINITIONS[entity.kind].needsSpotter ||
          spotted(state, entity.owner, e)) &&
        // A ground unit shoots a flyer that comes into weapon range but never
        // picks one it cannot already hit: it would have to leave its post or
        // route to chase something faster that ignores the terrain. Leaving the
        // flyer out here, before the nearest is chosen, keeps it from hiding a
        // ground target that is in range. An explicit attack order still chases.
        (!isAirborne(e) ||
          isAirborne(entity) ||
          inRange(entity, e, effectiveAttackRange(state, entity, e, weapon))),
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
  // A splash weapon (the Grenadier) hits every enemy in its blast, the
  // primary target included; every other weapon hits only its target. Both
  // apply the height difference between shooter and victim (topography).
  const splash = SPLASH[attacker.kind];
  if (splash)
    explode(
      state,
      attacker,
      { x: target.x, y: target.y },
      splash.radius,
      observer,
    );
  else
    applyDamage(
      target,
      effectiveAttackDamage(
        state,
        attacker,
        target,
        shotDamage(state, attacker, target),
      ),
      observer,
    );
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
        e.health > 0 &&
        canTarget(entity, e) &&
        // A target that moves onto unexplored ground is lost, so an order by
        // id cannot follow an enemy the owner can no longer see.
        canObserve(state, entity.owner, e),
    );
    if (!target) setOrder(entity, { type: "idle" });
  } else if (entity.order.type !== "move")
    target = nearestEnemy(
      state,
      entity,
      def.range + (entity.order.type === "attack-move" ? 2000 : 0),
    );
  if (target) {
    if (
      inRange(
        entity,
        target,
        effectiveAttackRange(state, entity, target, def.range),
      )
    ) {
      entity.facing = Math.atan2(target.y - entity.y, target.x - entity.x);
      // No spotter, no fire: a weapon that needs a spotter keeps its order
      // but holds fire until its side currently sees the target.
      const clear = !def.needsSpotter || spotted(state, entity.owner, target);
      if (clear && entity.nextAttack <= state.tick) {
        fireShot(state, entity, target, observer);
        releaseHealPulse(state, entity);
      }
    } else {
      const key = `fire:${target.id}:${Math.floor(target.x / TILE)},${Math.floor(target.y / TILE)}`;
      moveIntoArea(
        state,
        entity,
        key,
        (point) =>
          inRange(
            point,
            target,
            effectiveAttackRange(
              state,
              { ...point, owner: entity.owner },
              target,
              def.range,
            ),
          ),
        target,
      );
    }
  } else {
    treatWounded(state, entity);
    if (entity.order.type === "patrol")
      advancePatrol(state, entity, entity.order);
    else if (
      entity.order.type === "move" ||
      entity.order.type === "attack-move"
    ) {
      const result = move(state, entity, entity.order.destination);
      if (result === "arrived" || result === "unreachable")
        advanceMoveOrder(entity);
    }
  }
}
