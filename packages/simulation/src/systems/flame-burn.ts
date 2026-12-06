import {
  FLAME_BURN_DAMAGE,
  FLAME_BURN_INTERVAL,
  FLAME_BURN_TICKS,
} from "@bac/content";
import type { Entity, GameState } from "@bac/shared";
import { applyDamage, type DamageObserver } from "../entities";

export function ignite(state: GameState, victim: Entity): void {
  // Nothing to burn under an Iron Curtain (#810).
  if (victim.health <= 0 || victim.ironCurtain) return;
  victim.burn = {
    until: state.tick + FLAME_BURN_TICKS,
    nextDamage: victim.burn?.nextDamage ?? state.tick + FLAME_BURN_INTERVAL,
  };
}

export function resolveFlameBurns(
  state: GameState,
  observer?: DamageObserver,
): void {
  for (const unit of state.entities) {
    const burn = unit.burn;
    if (!burn) continue;
    if (unit.health > 0 && state.tick === burn.nextDamage)
      applyDamage(unit, FLAME_BURN_DAMAGE, observer);
    if (unit.health <= 0 || state.tick >= burn.until) delete unit.burn;
    else if (state.tick === burn.nextDamage)
      burn.nextDamage = Math.min(burn.until, state.tick + FLAME_BURN_INTERVAL);
  }
}
