import { ignite } from "./flame-burn";
import { smokeBlocks } from "./smoke";
import type { DamageObserver } from "../entities";
import {
  ELEVATION_VALLEY,
  ELEVATION_RANGE_BONUS,
  TILE,
  VANTAGE_RANGE_BONUS,
  type Entity,
  type GameState,
  type Point,
  type SniperTargetPriority,
} from "@bac/shared";
import { forEachNearbyUnit, spatialIndexFor } from "../spatial-index";
import { applyDamage, escortTarget } from "../entities";
import { pinOnHit } from "./pin";
import { DEFINITIONS, FLAME_HALF_ANGLE, RETALIATION_TICKS } from "@bac/content";
import { distance } from "../geometry";
import { event } from "../events";
import { advanceMoveOrder, setOrder } from "../orders";
import { canTarget, isAirborne, layerOf } from "../targeting";
import {
  move,
  moveIntoArea,
  walkingPast,
  type MovementResult,
} from "./movement";
import { advancePatrol } from "./patrol";
import { canObserve } from "../observation";
import { sameBattlefield } from "../layers";
import { protectedTunnel } from "../tunnels/protection";
import { releaseHealPulse, treatWounded } from "./healing";
import { autoTargetable, orderTargetCheck } from "../target-rules";
import { splashShot } from "./splash";
import {
  effectiveAttackDamage,
  effectiveAttackRange,
  entityElevation,
  hasVantageBonus,
} from "../topography";
import { spotted } from "./siege";
import { shotDamage } from "../damage";
import { weaponCooldown } from "./combat-stim";
import { isEntrenched } from "./trenches";
import { reveal } from "./camouflage";
import {
  deferCombatEffect,
  deferCombatFollowup,
  frozenTargetPosition,
  heldInCombat,
  markCombatHeld,
  type CombatPhase,
} from "./combat-queue";
import {
  attackGarrison,
  nearestEnemyGarrison,
  updateGarrisonAttack,
} from "../garrisons/combat";
import { attackPontoon, nearestEnemyPontoon } from "./pontoons";
import { isSetUp } from "./weapon-readiness";

export { isSetUp } from "./weapon-readiness";

/** Distance within which an idle combat unit assists a friendly unit taking fire (#509). */
export const IDLE_ASSIST_RADIUS = 4 * TILE;
/** Maximum distance an idle combat unit may step away from its guard post (#509). */
export const IDLE_GUARD_LEASH = 3 * TILE;
/** Maximum active return ticks per remembered post, independent of replanning. */
export const RETURN_TO_POST_MAX_TICKS = 600;
/** Recent shot window (ticks) that triggers nearby idle ally assistance (#509). */
const IDLE_ASSIST_WINDOW_TICKS = 20;

/**
 * Finds the nearest observed, legally targetable enemy that recently shot a
 * nearby friendly unit (within `IDLE_ASSIST_RADIUS` of `entity`) and can be
 * engaged without stepping further than `IDLE_GUARD_LEASH` from `anchor`.
 * Shares `autoAcquirable` with `nearestEnemy` and `retaliationTarget` so
 * assisting an ally never bypasses weapon, fog, tunnel, camouflage or flyer rules.
 */
function allyUnderFireAttacker(
  state: GameState,
  entity: Entity,
  anchor: Point,
): Entity | undefined {
  const def = DEFINITIONS[entity.kind];
  if (distance(entity, anchor) > IDLE_GUARD_LEASH) return undefined;
  const attackerIds = new Set<number>();
  for (const ev of state.events) {
    if (
      ev.type !== "shot" ||
      !ev.hit ||
      ev.owner === entity.owner ||
      ev.tick >= state.tick ||
      state.tick - ev.tick > IDLE_ASSIST_WINDOW_TICKS ||
      ev.hit.targetId === entity.id ||
      !DEFINITIONS[ev.hit.targetKind].movement
    )
      continue;
    const victim = state.entities.find((u) => u.id === ev.hit!.targetId);
    const victimPos = victim ?? ev.to;
    if (victim && victim.owner !== entity.owner) continue;
    if (distance(entity, victimPos) <= IDLE_ASSIST_RADIUS) {
      attackerIds.add(ev.entityId);
    }
  }
  if (attackerIds.size === 0) return undefined;
  return state.entities
    .filter(
      (e) =>
        attackerIds.has(e.id) &&
        autoAcquirable(state, entity, e) &&
        inRange(
          anchor,
          e,
          effectiveAttackRange(state, entity, e, def.weapon?.range ?? 0) +
            IDLE_GUARD_LEASH,
        ),
    )
    .sort(
      (a, b) => distance(a, entity) - distance(b, entity) || a.id - b.id,
    )[0];
}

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
  const range = DEFINITIONS[entity.kind].weapon?.range ?? 0;
  return (
    e.owner !== entity.owner &&
    e.health > 0 &&
    sameBattlefield(entity, e) &&
    !protectedTunnel(state, e) &&
    canTarget(entity, e) &&
    canObserve(state, entity.owner, e) &&
    // Smoke (#630): never across a cloud's edge.
    !smokeBlocks(state, entity, e) &&
    // A ground unit shoots a flyer that comes into weapon range but never
    // picks one it cannot already hit: it would have to leave its post or
    // route to chase something faster that ignores the terrain. Leaving the
    // flyer out here, before the nearest is chosen, keeps it from hiding a
    // ground target that is in range. An explicit attack order still chases.
    (!isAirborne(e) ||
      isAirborne(entity) ||
      inRange(entity, e, effectiveAttackRange(state, entity, e, range))) &&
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
  priority: SniperTargetPriority = "nearest",
): Entity | undefined {
  const favored = (target: Entity) =>
    priority !== "nearest" && DEFINITIONS[target.kind].armor === priority
      ? 0
      : 1;
  const needsSpotter = DEFINITIONS[entity.kind].needsSpotter;
  let best: Entity | undefined;
  let bestFavored = 2;
  let bestDist = Infinity;
  const consider = (e: Entity) => {
    if (
      !autoAcquirable(state, entity, e) ||
      (needsSpotter && !spotted(state, entity.owner, e))
    )
      return;
    const pos = frozenTargetPosition(state, e);
    const frozenTarget =
      pos.x === e.x && pos.y === e.y ? e : { ...e, x: pos.x, y: pos.y };
    if (
      !inRange(
        entity,
        frozenTarget,
        effectiveAttackRange(state, entity, frozenTarget, range),
      )
    )
      return;
    const f = favored(e);
    const d = distance(pos, entity);
    if (
      !best ||
      f < bestFavored ||
      (f === bestFavored &&
        (d < bestDist || (d === bestDist && e.id < best.id)))
    ) {
      best = e;
      bestFavored = f;
      bestDist = d;
    }
  };
  const index = spatialIndexFor(state);
  if (index) {
    const elevationPad = state.map.elevation
      ? Math.max(0, entityElevation(state, entity) - ELEVATION_VALLEY) *
        ELEVATION_RANGE_BONUS
      : 0;
    const vantagePad = hasVantageBonus(state, entity) ? VANTAGE_RANGE_BONUS : 0;
    // Pad slightly in case a unit walked just past maxRange before freezing.
    const maxRange = range + elevationPad + vantagePad + TILE;
    forEachNearbyUnit(index, entity.x, entity.y, maxRange, consider);
    for (const building of index.buildings) consider(building);
    for (const flyer of index.airborneUnits) consider(flyer);
    return best;
  }
  for (const e of state.entities) consider(e);
  return best;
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
  options?: { maskIdentity?: boolean },
): void {
  const def = DEFINITIONS[attacker.kind];
  const weapon = def.weapon;
  const weaponState = attacker.weapon;
  if (!weapon || !weaponState) return;
  if (
    attacker.kind === "flame-trooper" &&
    (attacker.order.type === "move" ||
      !isSetUp(state, attacker) ||
      !autoAcquirable(state, attacker, target) ||
      !inRange(
        attacker,
        target,
        effectiveAttackRange(state, attacker, target, weapon.range),
      ))
  )
    return;
  if (
    weapon.burst &&
    (!spotted(state, attacker.owner, target) ||
      smokeBlocks(state, attacker, target))
  )
    return;
  let shieldBefore = 0;
  deferCombatEffect(state, () => {
    shieldBefore = target.shield;
    // Firing gives a camouflaged unit away (#321).
    reveal(attacker);
  });
  // A blast with primary included (the Grenadier) hits every enemy around
  // the target once; every other weapon hits its primary target directly.
  const splash = def.splash;
  if (splash?.primary === "included") {
    splashShot(
      state,
      attacker,
      { x: target.x, y: target.y },
      splash,
      {},
      observer,
    );
  } else {
    const directDamage = effectiveAttackDamage(
      state,
      attacker,
      target,
      shotDamage(state, attacker, target, true),
    );
    deferCombatEffect(state, () => {
      applyDamage(target, directDamage, observer);
    });
  }
  if (attacker.kind === "flame-trooper") {
    const aim = Math.atan2(target.y - attacker.y, target.x - attacker.x);
    const coneHits: { victim: Entity; dmg: number }[] = [];
    for (const victim of state.entities) {
      if (
        victim.id === target.id ||
        !inRange(
          attacker,
          victim,
          effectiveAttackRange(state, attacker, victim, weapon.range),
        ) ||
        !autoAcquirable(state, attacker, victim)
      )
        continue;
      const angle = Math.atan2(victim.y - attacker.y, victim.x - attacker.x);
      if (Math.cos(angle - aim) < Math.cos(FLAME_HALF_ANGLE) - Number.EPSILON)
        continue;
      coneHits.push({
        victim,
        dmg: effectiveAttackDamage(
          state,
          attacker,
          victim,
          shotDamage(state, attacker, victim, true),
        ),
      });
    }
    deferCombatEffect(state, () => {
      ignite(state, target);
      for (const hit of coneHits) {
        applyDamage(hit.victim, hit.dmg, observer);
        ignite(state, hit.victim);
        hit.victim.lastAttackerId = attacker.id;
        hit.victim.lastAttackedTick = state.tick;
      }
    });
  }
  const maskIdentity = options?.maskIdentity ?? false;
  const attackerX = attacker.x;
  const attackerY = attacker.y;
  const targetX = target.x;
  const targetY = target.y;
  deferCombatEffect(state, () => {
    // An Attack Dog's bite also pins the infantry it hits (#423).
    pinOnHit(state, attacker, target);
    target.lastAttackerId = maskIdentity ? null : attacker.id;
    target.lastAttackedTick = state.tick;
    if (maskIdentity) {
      state.events.push({
        tick: state.tick,
        type: "shot",
        entityId: 0,
        owner: attacker.owner,
        from: { x: attackerX, y: attackerY },
        to: { x: targetX, y: targetY },
      });
    } else {
      event(state, "shot", attacker, target, {
        shooterKind: attacker.kind,
        targetId: target.id,
        targetKind: target.kind,
        shield:
          shieldBefore === target.shield
            ? "none"
            : target.shield > 0
              ? "absorbed"
              : "broken",
      });
    }
  });
  const shotsFired = (weaponState.burstShotsFired ?? 0) + 1;
  if (weapon.burst && shotsFired < weapon.burst.shots) {
    weaponState.burstShotsFired = shotsFired;
    weaponState.nextAttack = state.tick + weapon.burst.interval;
  } else {
    delete weaponState.burstShotsFired;
    weaponState.nextAttack = state.tick + weaponCooldown(state, attacker);
  }
  // The splash belongs to the main weapon; a secondary anti-air gun's shot
  // at a flyer does not splash.
  if (
    splash?.primary === "excluded" &&
    !(def.airDamagePercent !== undefined && isAirborne(target))
  )
    splashShot(
      state,
      attacker,
      target,
      splash,
      { entityId: target.id, layer: layerOf(target.kind) },
      observer,
    );
}

/**
 * Fires at `target` when it is in range ("arrived"), and otherwise closes in
 * on it ("unreachable" when no route leads into range).
 */
function engage(
  state: GameState,
  entity: Entity,
  target: Entity,
  observer?: DamageObserver,
  phase: CombatPhase = "all",
): MovementResult {
  const def = DEFINITIONS[entity.kind];
  const { weapon } = def;
  const reload = entity.weapon;
  if (!weapon || !reload) return "unreachable";
  const targetPoint =
    phase === "move" ? frozenTargetPosition(state, target) : target;
  const targetAt =
    targetPoint === target
      ? target
      : { ...target, x: targetPoint.x, y: targetPoint.y };
  // High ground lengthens the reach and low ground shortens it (#225).
  const range = effectiveAttackRange(state, entity, targetAt, weapon.range);
  if (inRange(entity, targetAt, range)) {
    if (phase === "move") return "arrived";
    entity.facing = Math.atan2(target.y - entity.y, target.x - entity.x);
    // No spotter, no fire: a weapon that needs a spotter keeps its order
    // but holds fire until its side currently sees the target.
    // A weapon that needs setting up keeps its order but holds fire until
    // the unit has stood still long enough (see `isSetUp`).
    // Across a smoke edge (#630) it keeps its order but holds fire until
    // both are on the same side of it.
    const clear =
      (!def.needsSpotter || spotted(state, entity.owner, target)) &&
      isSetUp(state, entity) &&
      !smokeBlocks(state, entity, target);
    if (clear && reload.nextAttack <= state.tick) {
      fireShot(state, entity, target, observer);
      deferCombatFollowup(state, () => {
        releaseHealPulse(state, entity);
      });
    }
    if (phase === "fire") markCombatHeld(state, entity.id);
    return "arrived";
  } else {
    if (phase === "fire") return "moving";
    const key = `fire:${target.id}:${Math.floor(targetAt.x / TILE)},${Math.floor(targetAt.y / TILE)}`;
    return moveIntoArea(
      state,
      entity,
      key,
      (point) =>
        inRange(
          point,
          targetAt,
          effectiveAttackRange(
            state,
            { ...point, owner: entity.owner, kind: entity.kind },
            targetAt,
            weapon.range,
          ),
        ),
      targetAt,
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

/** Fires at `target` in place if it is already within effective weapon range; never moves. */
function fireIfInRange(
  state: GameState,
  entity: Entity,
  target: Entity,
  observer?: DamageObserver,
): boolean {
  const def = DEFINITIONS[entity.kind];
  const { weapon } = def;
  const reload = entity.weapon;
  if (!weapon || !reload) return false;
  const range = effectiveAttackRange(state, entity, target, weapon.range);
  if (!inRange(entity, target, range)) return false;
  entity.facing = Math.atan2(target.y - entity.y, target.x - entity.x);
  const clear =
    (!def.needsSpotter || spotted(state, entity.owner, target)) &&
    isSetUp(state, entity);
  if (clear && reload.nextAttack <= state.tick) {
    fireShot(state, entity, target, observer);
    deferCombatFollowup(state, () => {
      releaseHealPulse(state, entity);
    });
  }
  return true;
}

/**
 * Hold Position: stay anchored on this spot. Never chase, never retaliate
 * beyond weapon range, and never abandon post for air threats or ally assist.
 * Healers still treat wounded allies already within heal range. Also used by
 * a vehicle waiting its turn beside a busy Repair Depot (#747), which keeps
 * its order and its place in line.
 */
export function holdAndFire(
  state: GameState,
  entity: Entity,
  observer?: DamageObserver,
  phase: CombatPhase = "all",
): void {
  if (entity.ambush) return;
  const def = DEFINITIONS[entity.kind];
  const weapon = def.weapon;
  if (!weapon || !entity.weapon) return;
  if (phase !== "move") {
    if (def.prioritizesAirThreats) {
      const threat = nearestAirThreat(state, entity);
      if (threat && fireIfInRange(state, entity, threat, observer)) {
        if (phase === "fire") markCombatHeld(state, entity.id);
        return;
      }
    }
    const inReach = nearestEnemy(state, entity, weapon.range);
    if (inReach && fireIfInRange(state, entity, inReach, observer)) {
      if (phase === "fire") markCombatHeld(state, entity.id);
      return;
    }
  }
  if (phase !== "fire") treatWounded(state, entity);
}

export function updateCombatUnit(
  state: GameState,
  entity: Entity,
  observer?: DamageObserver,
  phase: CombatPhase = "all",
): void {
  if (entity.ambush) return;
  if (phase === "move" && heldInCombat(state, entity.id)) return;
  if (entity.order.type === "attack-garrison")
    return updateGarrisonAttack(state, entity, observer, phase);
  const def = DEFINITIONS[entity.kind];
  const weapon = def.weapon;
  if (!weapon || !entity.weapon) return;
  if (
    phase !== "move" &&
    def.firesWhileMoving &&
    entity.order.type === "move" &&
    entity.weapon.nextAttack <= state.tick &&
    isSetUp(state, entity)
  ) {
    const target = nearestEnemy(state, entity, weapon.range);
    if (target) fireShot(state, entity, target, observer);
  }
  if (entity.order.type === "hold-position")
    return holdAndFire(state, entity, observer, phase);
  // An air duel comes first (#328): a unit with `prioritizesAirThreats`
  // fights an enemy flyer that can shoot it, whatever its order, except a
  // plain move (so a player can still pull it out). Its order is left as it
  // is, so it carries on with it once the threat is gone.
  if (def.prioritizesAirThreats && entity.order.type !== "move") {
    const threat = nearestAirThreat(state, entity);
    if (threat) {
      engage(state, entity, threat, observer, phase);
      return;
    }
  }
  let target: Entity | undefined;
  if (entity.order.type === "escort") {
    const harvester = escortTarget(state, entity.owner, entity.order.targetId);
    if (!harvester) {
      if (phase !== "fire") setOrder(entity, { type: "idle" });
      return;
    }
    // Leave room to turn at the deposit and headquarters. Regroup before firing.
    if (distance(entity, harvester) > 2 * TILE) {
      if (phase !== "fire") move(state, entity, harvester);
      return;
    }
    target = nearestEnemy(state, entity, weapon.range);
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
    if (!target && phase !== "fire") setOrder(entity, { type: "idle" });
  } else if (entity.order.type === "idle") {
    // Idle target priority:
    // 1. In-range enemy (ordinary auto-acquisition)
    // 2. Self-retaliation (#273) when hit from beyond weapon range
    // 3. Bounded nearby-ally assist (#509) within IDLE_GUARD_LEASH of guardPost
    const inRange = nearestEnemy(state, entity, weapon.range);
    // Retaliation applies only when nothing is inside own search range.
    const retaliation = inRange ? undefined : retaliationTarget(state, entity);
    target = inRange ?? retaliation;
    // Return to post after retaliation (#843): remember the idle tile this
    // unit is pulled off, only when retaliation (not an in-range enemy or a
    // player order) starts the chase and no post is already remembered (a
    // re-engagement keeps the original post; independent of #509 `guardPost`).
    if (retaliation && !entity.retaliationPost)
      entity.retaliationPost = { x: entity.x, y: entity.y };
    if (
      !target &&
      !def.needsSpotter &&
      !isAirborne(entity) &&
      !isEntrenched(state, entity)
    ) {
      const anchor = entity.guardPost ?? entity.retaliationPost ?? entity;
      const attacker = allyUnderFireAttacker(state, entity, anchor);
      if (attacker) {
        // A retaliation return already remembers where to go after the assist.
        // Keep any earlier guard post, but do not record a mid-return anchor.
        if (!entity.retaliationPost)
          entity.guardPost ??= { x: entity.x, y: entity.y };
        target = attacker;
      }
    }
  } else if (entity.order.type !== "move")
    // Attack-moving and patrolling units answer a longer-ranged attacker once
    // nothing is within their own reach. Move and escort orders keep the
    // player's intent; an explicit attack order already names its target.
    target =
      nearestEnemy(
        state,
        entity,
        weapon.range + (entity.order.type === "attack-move" ? 2000 : 0),
      ) ?? retaliationTarget(state, entity);
  // An attack-move walks past an enemy it found unreachable (#467) and tries
  // it again only on its replan tick; meanwhile it still fires at enemies
  // already within weapon range, which need no route.
  let passing: number | undefined;
  if (
    target &&
    entity.order.type === "attack-move" &&
    walkingPast(state, entity, target.id)
  ) {
    passing = target.id;
    target = nearestEnemy(state, entity, weapon.range);
  }
  if (
    !target &&
    entity.order.type !== "move" &&
    entity.order.type !== "attack"
  ) {
    const shell = nearestEnemyGarrison(state, entity, weapon.range);
    if (shell && attackGarrison(state, entity, shell, observer, phase)) return;
    if (state.pontoons?.length) {
      const pontoonTarget = nearestEnemyPontoon(state, entity, weapon.range);
      if (
        pontoonTarget &&
        attackPontoon(state, entity, pontoonTarget, observer, phase)
      )
        return;
    }
  }
  const approach = target && engage(state, entity, target, observer, phase);
  if (phase === "fire") return;
  if (target && approach === "unreachable") {
    // Like a move to an unreachable spot, an attack order on a target no
    // route can bring into range ends instead of waiting forever.
    if (entity.order.type === "attack") setOrder(entity, { type: "idle" });
    passing = target.id;
  }
  if (
    !target ||
    (approach === "unreachable" && entity.order.type === "attack-move")
  ) {
    treatWounded(state, entity);
    if (entity.order.type === "idle" && entity.retaliationPost) {
      // Return to post after retaliation (#843): no target in range, no
      // retaliation, no #509 ally-assist -> walk back; `setOrder` cancels.
      returnToPost(state, entity, entity.retaliationPost);
    } else if (entity.order.type === "idle" && entity.guardPost) {
      const result = move(state, entity, entity.guardPost, {
        settleInCrowd: true,
      });
      if (result === "arrived" || result === "unreachable")
        delete entity.guardPost;
    } else if (entity.order.type === "patrol")
      advancePatrol(state, entity, entity.order);
    else if (
      entity.order.type === "move" ||
      entity.order.type === "attack-move"
    ) {
      const result = move(state, entity, entity.order.destination, {
        settleInCrowd: true,
        passing,
      });
      if (result === "arrived" || result === "unreachable")
        advanceMoveOrder(entity);
    }
  }
}

function returnToPost(
  state: GameState,
  entity: Entity,
  post: NonNullable<Entity["retaliationPost"]>,
): void {
  const result = move(state, entity, post, { exact: true });
  if (result === "arrived" || result === "unreachable") {
    delete entity.retaliationPost;
    return;
  }

  // Replanning resets the movement counter. Charge the post's own budget
  // on every return tick, including sidesteps that briefly reduce distance.
  post.returnTicks = (post.returnTicks ?? 0) + 1;
  if (post.returnTicks >= RETURN_TO_POST_MAX_TICKS)
    delete entity.retaliationPost;
}

/**
 * Whether `entity`'s weapon may fire as far as setting up goes: always for a
 * weapon without `setupTicks`, otherwise once that many ticks have passed
 * since the unit last moved (#253). Derived from the tick, so both players
 * and every order follow the same rule.
 */
