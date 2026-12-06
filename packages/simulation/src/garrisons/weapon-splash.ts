import {
  TILE,
  type Entity,
  type GameState,
  type Garrison,
  type Layer,
  type Point,
} from "@bac/shared";
import { applyDamage, type DamageObserver } from "../entities";
import { shotDamage } from "../damage";
import { distance } from "../geometry";
import { canTarget, layerOf } from "../targeting";
import { effectiveAttackDamage } from "../topography";
import { protectedTunnel } from "../tunnels/protection";
import { damageGarrison, garrisonShotDamage } from "./damage";
import { garrisonDistance } from "./state";

/** Shared capped secondary blast: shells and field entities compete for the same victim slots. */
export function weaponSplash(
  state: GameState,
  attacker: Entity,
  center: Point,
  layer: Layer,
  splash: { percent: number; tileRadius: number; maxTargets: number },
  excluded: { entityId?: number; garrisonId?: number },
  observer?: DamageObserver,
): void {
  type Victim =
    { type: "entity"; value: Entity } | { type: "shell"; value: Garrison };
  const victims: Victim[] = state.entities
    .filter(
      (unit) =>
        unit.id !== excluded.entityId &&
        unit.owner !== attacker.owner &&
        unit.health > 0 &&
        layerOf(unit.kind) === layer &&
        canTarget(attacker, unit) &&
        !protectedTunnel(state, unit) &&
        distance(unit, center) <= splash.tileRadius * TILE,
    )
    .map((value) => ({ type: "entity", value }));
  if (layer === "ground" && !attacker.tunnel)
    for (const building of state.garrisons ?? [])
      if (
        building.id !== excluded.garrisonId &&
        building.owner !== attacker.owner &&
        building.health > 0 &&
        garrisonDistance(building, center) <= splash.tileRadius * TILE
      )
        victims.push({ type: "shell", value: building });
  const gap = (victim: Victim) =>
    victim.type === "shell"
      ? garrisonDistance(victim.value, center)
      : distance(victim.value, center);
  victims.sort(
    (a, b) =>
      gap(a) - gap(b) ||
      a.value.id - b.value.id ||
      (a.type === b.type ? 0 : a.type === "entity" ? -1 : 1),
  );
  for (const victim of victims.slice(0, splash.maxTargets)) {
    const direct =
      victim.type === "shell"
        ? garrisonShotDamage(state, attacker, victim.value)
        : effectiveAttackDamage(
            state,
            attacker,
            victim.value,
            shotDamage(state, attacker, victim.value),
          );
    const damage = Math.max(
      1,
      Math.floor((direct * splash.percent + 50) / 100),
    );
    if (victim.type === "shell") damageGarrison(state, victim.value, damage);
    else applyDamage(victim.value, damage, observer);
    state.events.push({
      tick: state.tick,
      type: "splash-hit",
      entityId: attacker.id,
      owner: attacker.owner,
      from: { x: center.x, y: center.y },
      to: { x: victim.value.x, y: victim.value.y },
    });
  }
}
