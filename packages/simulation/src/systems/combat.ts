import type { DamageObserver } from "../entities";
import { TILE, type Entity, type GameState, type Point } from "@bac/shared";
import { applyDamage, escortTarget } from "../entities";
import { DEFINITIONS, RETALIATION_TICKS, SPLASH } from "@bac/content";
import { distance } from "../geometry";
import { event } from "../events";
import { advanceMoveOrder, setOrder } from "../orders";
import { canTarget, isAirborne, layerOf } from "../targeting";
import { move, moveIntoArea } from "./movement";
import { advancePatrol } from "./patrol";
import { canObserve } from "../observation";
import { sameBattlefield } from "../layers";
import { protectedTunnel } from "../tunnels/protection";
import { releaseHealPulse, treatWounded } from "./healing";
import { autoTargetable, orderTargetCheck } from "../target-rules";
import { explode } from "./splash";
import { effectiveAttackDamage, effectiveAttackRange } from "../topography";
import { spotted } from "./siege";
import { shotDamage } from "../damage";
import { entitiesNear, MAX_RADIUS, MAX_RANGE_BONUS } from "../spatial-index";

export function inRange(entity: Point, target: Entity, range: number): boolean {
  return distance(entity, target) <= range + DEFINITIONS[target.kind].radius;
}

/**
 * Whether `entity` may pick `e` as a target on its own, wherever it is: a
 * living, observed enemy on the same battlefield that its weapon can hit and
 * that automatic targeting allows. A ground unit never picks a flyer it
 * cannot already hit (see below). Both `nearestEnemy` and the retaliation
 * fallback ask this, so answering an attacker never bypasses a rule that
 * ordinary target acquisition follows.
 */
function autoAcquirable(state: GameState, entity: Entity, e: Entity): boolean {
  const weapon = DEFINITIONS[entity.kind].range;
  return (
    e.owner !== entity.owner &&
    e.health > 0 &&
    sameBattlefield(entity, e) &&
    !protectedTunnel(state, e) &&
    canTarget(entity, e) &&
    canObserve(state, entity.owner, e) &&
    // A ground unit shoots a flyer that comes into weapon range but never
    // picks one it cannot already hit: it would have to leave its post or
    // route to chase something faster that ignores the terrain. Leaving the
    // flyer out here, before the nearest is chosen, keeps it from hiding a
    // ground target that is in range. An explicit attack order still chases.
    (!isAirborne(e) ||
      isAirborne(entity) ||
      inRange(entity, e, effectiveAttackRange(state, entity, e, weapon))) &&
    autoTargetable(entity.kind, e.kind)
  );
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
        autoAcquirable(state, entity, e) &&
        inRange(entity, e, effectiveAttackRange(state, entity, e, range)) &&
        (!DEFINITIONS[entity.kind].needsSpotter ||
          spotted(state, entity.owner, e)),
    )
    .sort(
      (a, b) => distance(a, entity) - distance(b, entity) || a.id - b.id,
    )[0];
}

/**
 * The enemy that shot `entity` within the last `RETALIATION_TICKS`, if it is
 * still a target `entity` could pick on its own (`autoAcquirable`: alive,
 * observed, and one its weapon can hit). Only consulted when no enemy is
 * inside the unit's own search range, so it lets units answer longer-ranged
 * attackers without changing which target they pick in an ordinary fight.
 * A ground-only weapon never answers a flyer, and a ground unit never chases
 * a flyer beyond its reach, exactly as with ordinary acquisition.
 */
export function retaliationTarget(
  state: GameState,
  entity: Entity,
): Entity | undefined {
  if (
    entity.lastAttackerId === null ||
    state.tick - entity.lastAttackedTick > RETALIATION_TICKS
  )
    return undefined;
  const attacker = state.entities.find((e) => e.id === entity.lastAttackerId);
  return attacker && autoAcquirable(state, entity, attacker)
    ? attacker
    : undefined;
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
  target.lastAttackerId = attacker.id;
  target.lastAttackedTick = state.tick;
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
  // The splash belongs to the main weapon; a secondary anti-air gun's shot
  // at a flyer does not splash.
  if (def.splash && !(def.airDamagePercent !== undefined && isAirborne(target)))
    splashShot(state, attacker, target, def.splash, observer);
}

/**
 * The other enemies a splash weapon hits around `target`: on the target's
 * layer, that the weapon can hit and that are not protected tunnel
 * entrances, within the splash radius of the target's
 * centre, nearest first (ties by id, so the choice is deterministic).
 */
export function splashTargets(
  state: Readonly<GameState>,
  attacker: Entity,
  target: Entity,
  splash: { tileRadius: number; maxTargets: number },
): Entity[] {
  const layer = layerOf(target.kind);
  return state.entities
    .filter(
      (e) =>
        e.id !== target.id &&
        e.owner !== attacker.owner &&
        e.health > 0 &&
        layerOf(e.kind) === layer &&
        canTarget(attacker, e) &&
        // An enemy tunnel entrance stays protected until the whole connection
        // is built; the filter runs before the cap, so it takes no victim slot.
        !protectedTunnel(state, e) &&
        distance(e, target) <= splash.tileRadius * TILE,
    )
    .sort((a, b) => distance(a, target) - distance(b, target) || a.id - b.id)
    .slice(0, splash.maxTargets);
}

/**
 * Splash damage: a share of a direct shot against that victim, so armor,
 * shields and the height between shooter and victim apply as for a direct hit.
 */
function splashShot(
  state: GameState,
  attacker: Entity,
  target: Entity,
  splash: { percent: number; tileRadius: number; maxTargets: number },
  observer?: DamageObserver,
): void {
  for (const victim of splashTargets(state, attacker, target, splash)) {
    const direct = effectiveAttackDamage(
      state,
      attacker,
      victim,
      shotDamage(state, attacker, victim),
    );
    applyDamage(
      victim,
      Math.max(1, Math.floor((direct * splash.percent + 50) / 100)),
      observer,
    );
    // From the impact point to the neighbor, so the effect spreads outwards.
    state.events.push({
      tick: state.tick,
      type: "splash-hit",
      entityId: attacker.id,
      from: { x: target.x, y: target.y },
      to: { x: victim.x, y: victim.y },
      owner: attacker.owner,
    });
  }
}

/** Fires at `target` when it is in range, and otherwise closes in on it. */
function engage(
  state: GameState,
  entity: Entity,
  target: Entity,
  observer?: DamageObserver,
): void {
  const def = DEFINITIONS[entity.kind];
  // High ground lengthens the reach and low ground shortens it (#225).
  const range = effectiveAttackRange(state, entity, target, def.range);
  if (inRange(entity, target, range)) {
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
            { ...point, owner: entity.owner, kind: entity.kind },
            target,
            def.range,
          ),
        ),
      target,
    );
  }
}

/**
 * The nearest enemy flyer that can shoot `entity` and that it can shoot back,
 * within its sight and observed by its side (ties by id).
 */
export function nearestAirThreat(
  state: Readonly<GameState>,
  entity: Entity,
): Entity | undefined {
  const sight = DEFINITIONS[entity.kind].vision;
  return state.entities
    .filter(
      (e) =>
        e.owner !== entity.owner &&
        e.health > 0 &&
        isAirborne(e) &&
        canTarget(e, entity) &&
        canTarget(entity, e) &&
        distance(e, entity) <= sight &&
        canObserve(state, entity.owner, e),
    )
    .sort(
      (a, b) => distance(a, entity) - distance(b, entity) || a.id - b.id,
    )[0];
}

export function updateCombatUnit(
  state: GameState,
  entity: Entity,
  observer?: DamageObserver,
): void {
  const def = DEFINITIONS[entity.kind];
  // An air duel comes first (#328): a unit with `prioritizesAirThreats`
  // fights an enemy flyer that can shoot it, whatever its order, except a
  // plain move (so a player can still pull it out). Its order is left as it
  // is, so it carries on with it once the threat is gone.
  if (def.prioritizesAirThreats && entity.order.type !== "move") {
    const threat = nearestAirThreat(state, entity);
    if (threat) {
      engage(state, entity, threat, observer);
      return;
    }
  }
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
        sameBattlefield(entity, e) &&
        !protectedTunnel(state, e) &&
        e.health > 0 &&
        canTarget(entity, e) &&
        // A target that moves onto unexplored ground is lost, so an order by
        // id cannot follow an enemy the owner can no longer see.
        canObserve(state, entity.owner, e) &&
        orderTargetCheck(entity.kind, e.kind).ok,
    );
    if (!target) setOrder(entity, { type: "idle" });
  } else if (entity.order.type !== "move")
    // Idle, attack-moving and patrolling units answer a longer-ranged
    // attacker once nothing is within their own reach. Move and escort orders
    // keep the player's intent; an explicit attack order already names its
    // target.
    target =
      nearestEnemy(
        state,
        entity,
        def.range + (entity.order.type === "attack-move" ? 2000 : 0),
      ) ?? retaliationTarget(state, entity);
  if (target) engage(state, entity, target, observer);
  else {
    treatWounded(state, entity);
    if (entity.order.type === "patrol")
      advancePatrol(state, entity, entity.order);
    else if (
      entity.order.type === "move" ||
      entity.order.type === "attack-move"
    ) {
      const result = move(state, entity, entity.order.destination, {
        settleInCrowd: true,
      });
      if (result === "arrived" || result === "unreachable")
        advanceMoveOrder(entity);
    }
  }
}
