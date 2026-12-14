import type { DamageObserver } from "../entities";
import type { Entity, GameState } from "@bac/shared";
import { DEFINITIONS } from "@bac/content";
import { fireShot, inRange, nearestEnemy } from "./combat";
import { effectiveAttackRange } from "../topography";
import { attackGarrison, nearestEnemyGarrison } from "../garrisons/combat";

/**
 * Stationary defenses: inactive while under construction, then fire at the
 * nearest legal enemy in range. Sniper Towers may prefer an armor class,
 * falling back to nearest. Defenses never move or pursue.
 */
export function updateDefense(
  state: GameState,
  building: Entity,
  observer?: DamageObserver,
): void {
  if (building.construction > 0) {
    building.construction--;
    return;
  }
  const weapon = DEFINITIONS[building.kind].weapon;
  const weaponState = building.weapon;
  if (!weapon || !weaponState) return;
  const target = nearestEnemy(
    state,
    building,
    weapon.range,
    building.kind === "sniper-tower"
      ? building.sniperTargetPriority
      : undefined,
  );
  if (!target) {
    const shell = nearestEnemyGarrison(state, building, weapon.range);
    if (shell) attackGarrison(state, building, shell, observer, "fire");
    return;
  }
  if (
    !inRange(
      building,
      target,
      effectiveAttackRange(state, building, target, weapon.range),
    )
  )
    return;
  building.facing = Math.atan2(target.y - building.y, target.x - building.x);
  if (weaponState.nextAttack <= state.tick)
    fireShot(state, building, target, observer);
}
