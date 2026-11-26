import type { Entity, GameState } from "@bac/shared";
import {
  DAMAGE_PERCENT,
  DEFINITIONS,
  TRENCH_COVER_PERCENT,
  veterancyDamagePercent,
} from "@bac/content";
import { weaponDamage } from "./research";
import { isAirborne } from "./targeting";
import { isEntrenched } from "./systems/trenches";

/**
 * Damage one shot from `attacker` deals to `target`: the attacker's weapon
 * damage including research, scaled by the weapon/armor percentage, rounded
 * half up once and never below 1. Friendly infantry entrenched in a trench
 * receive cover reduction (TRENCH_COVER_PERCENT). Shields absorb the result
 * like any damage. Unarmed attackers deal 0. Mines and airstrikes do not use
 * this rule.
 */
export function shotDamage(
  state: Readonly<GameState>,
  attacker: Entity,
  target: Entity,
): number {
  const def = DEFINITIONS[attacker.kind];
  // A veteran or elite unit hits harder (veterancy).
  const full = Math.floor(
    (weaponDamage(state, attacker) * veterancyDamagePercent(attacker.kills) +
      50) /
      100,
  );
  // A secondary gun against flyers (the Attack Helicopter's chin gun).
  const raw =
    def.airDamagePercent !== undefined && isAirborne(target)
      ? Math.floor((full * def.airDamagePercent + 50) / 100)
      : full;
  const weapon = def.weapon;
  if (raw <= 0 || weapon === null) return 0;
  const percent = DAMAGE_PERCENT[weapon][DEFINITIONS[target.kind].armor];
  const base = Math.max(1, Math.floor((raw * percent + 50) / 100));
  if (isEntrenched(state, target)) {
    return Math.max(1, Math.floor((base * TRENCH_COVER_PERCENT + 50) / 100));
  }
  return base;
}
