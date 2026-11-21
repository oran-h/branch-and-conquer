import type { DamageObserver } from "../entities";
import type { Entity, GameState } from "@bac/shared";
import { DEFINITIONS } from "@bac/content";
import { fireShot, inRange, nearestEnemy } from "./combat";
import { effectiveAttackRange } from "../topography";

/**
 * Stationary defenses: inactive while under construction, then fire at the
 * nearest enemy in range. They never move or pursue.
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
  const def = DEFINITIONS[building.kind];
  const target = nearestEnemy(state, building, def.range);
  if (
    !target ||
    !inRange(
      building,
      target,
      effectiveAttackRange(state, building, target, def.range),
    )
  )
    return;
  building.facing = Math.atan2(target.y - building.y, target.x - building.x);
  if (building.nextAttack <= state.tick)
    fireShot(state, building, target, observer);
}
