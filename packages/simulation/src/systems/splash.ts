import {
  TILE,
  type Entity,
  type GameState,
  type Garrison,
  type Layer,
  type Point,
  type SplashProfile,
} from "@bac/shared";
import { DEFINITIONS, FOOTPRINT } from "@bac/content";
import { applyDamage, type DamageObserver } from "../entities";
import { isBuilding, tileOf } from "../buildings/occupancy";
import { shotDamage } from "../damage";
import { distance } from "../geometry";
import { canTarget, layerOf } from "../targeting";
import { effectiveAttackDamage } from "../topography";
import { protectedTunnel } from "../tunnels/protection";
import { damageGarrison, garrisonShotDamage } from "../garrisons/damage";
import { garrisonDistance } from "../garrisons/state";
import { deferCombatEffect } from "./combat-queue";

const ALL_LAYERS: readonly Layer[] = ["ground", "air"];

/**
 * Whether a blast of `radius` around `center` reaches an entity: a unit when
 * the blast touches its body, a building when it touches any part of its
 * footprint. Integer arithmetic keeps the result exact and deterministic.
 */
export function blastReaches(
  entity: Entity,
  center: Point,
  radius: number,
): boolean {
  if (isBuilding(entity)) {
    const { tileX, tileY } = tileOf(entity);
    const half = FOOTPRINT[entity.kind];
    const left = (tileX - half) * TILE,
      right = (tileX + half + 1) * TILE,
      top = (tileY - half) * TILE,
      bottom = (tileY + half + 1) * TILE;
    const dx = center.x - Math.max(left, Math.min(center.x, right)),
      dy = center.y - Math.max(top, Math.min(center.y, bottom));
    return dx * dx + dy * dy <= radius * radius;
  }
  const reach = radius + DEFINITIONS[entity.kind].radius;
  const dx = entity.x - center.x,
    dy = entity.y - center.y;
  return dx * dx + dy * dy <= reach * reach;
}

export interface SplashOptions {
  entityId?: number;
  garrisonId?: number;
  layer?: Layer;
}

type SplashVictim =
  { type: "entity"; value: Entity } | { type: "shell"; value: Garrison };

function scaleDamage(direct: number, percent: number): number {
  return percent === 100
    ? direct
    : Math.max(1, Math.floor((direct * percent + 50) / 100));
}

function blastGap(
  victim: SplashVictim,
  center: Point,
  reach: SplashProfile["reach"],
): number {
  if (victim.type === "shell") return garrisonDistance(victim.value, center);
  const centerDist = distance(victim.value, center);
  if (reach === "centre") return centerDist;
  return Math.max(0, centerDist - DEFINITIONS[victim.value.kind].radius);
}

/**
 * Applies a unit's `SplashProfile` blast around `center`, hitting living enemy
 * units, buildings, and garrison shells without hurting the shooter's side or
 * protected tunnels. Capped blasts take the nearest victims first (ties by id);
 * uncapped blasts hit every victim in deterministic state order.
 */
export function splashShot(
  state: GameState,
  attacker: Entity,
  center: Point,
  splash: SplashProfile,
  options: SplashOptions = {},
  observer?: DamageObserver,
): void {
  const includeGarrisons =
    !attacker.tunnel &&
    (options.layer !== undefined
      ? options.layer === "ground"
      : (DEFINITIONS[attacker.kind].targets ?? ALL_LAYERS).includes("ground"));
  const entityInReach = (entity: Entity): boolean =>
    splash.reach === "body"
      ? blastReaches(entity, center, splash.radius)
      : distance(entity, center) <= splash.radius;

  const hitVictim = (victim: SplashVictim): void => {
    if (victim.type === "shell") {
      const damage = scaleDamage(
        garrisonShotDamage(state, attacker, victim.value),
        splash.percent,
      );
      deferCombatEffect(state, () => {
        damageGarrison(state, victim.value, damage);
      });
    } else {
      const damage = scaleDamage(
        effectiveAttackDamage(
          state,
          attacker,
          victim.value,
          shotDamage(state, attacker, victim.value),
        ),
        splash.percent,
      );
      deferCombatEffect(state, () => {
        applyDamage(victim.value, damage, observer);
      });
    }
    if (splash.primary === "excluded") {
      deferCombatEffect(state, () => {
        state.events.push({
          tick: state.tick,
          type: "splash-hit",
          entityId: attacker.id,
          owner: attacker.owner,
          from: { x: center.x, y: center.y },
          to: { x: victim.value.x, y: victim.value.y },
        });
      });
    }
  };

  const matchingShells: Garrison[] = [];
  if (includeGarrisons) {
    for (const building of state.garrisons ?? []) {
      if (
        building.id !== options.garrisonId &&
        building.owner !== attacker.owner &&
        building.health > 0 &&
        garrisonDistance(building, center) <= splash.radius
      )
        matchingShells.push(building);
    }
  }

  const matchingEntities: Entity[] = [];
  for (const entity of state.entities) {
    if (
      entity.id !== options.entityId &&
      entity.owner !== attacker.owner &&
      entity.health > 0 &&
      (options.layer === undefined || layerOf(entity.kind) === options.layer) &&
      !protectedTunnel(state, entity) &&
      canTarget(attacker, entity) &&
      entityInReach(entity)
    )
      matchingEntities.push(entity);
  }

  if (splash.maxTargets === undefined) {
    for (const value of matchingShells) hitVictim({ type: "shell", value });
    for (const value of matchingEntities) hitVictim({ type: "entity", value });
    return;
  }

  const victims: SplashVictim[] = [
    ...matchingEntities.map((value): SplashVictim => ({
      type: "entity",
      value,
    })),
    ...matchingShells.map((value): SplashVictim => ({ type: "shell", value })),
  ];
  victims.sort(
    (a, b) =>
      blastGap(a, center, splash.reach) - blastGap(b, center, splash.reach) ||
      a.value.id - b.value.id ||
      (a.type === b.type ? 0 : a.type === "entity" ? -1 : 1),
  );
  for (const victim of victims.slice(0, splash.maxTargets)) hitVictim(victim);
}
