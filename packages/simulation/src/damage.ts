import type { Entity, GameState } from "@bac/shared";
import { DAMAGE_PERCENT, DEFINITIONS } from "@bac/content";
import { weaponDamage } from "./research";

/**
 * Damage one shot from `attacker` deals to `target`: the attacker's weapon
 * damage including research, scaled by the weapon/armor percentage, rounded
 * half up once and never below 1. Shields absorb the result like any damage.
 * Unarmed attackers deal 0. Mines and airstrikes do not use this rule.
 */
export function shotDamage(
  state: Readonly<GameState>,
  attacker: Entity,
  target: Entity,
): number {
  const raw = weaponDamage(state, attacker);
  const weapon = DEFINITIONS[attacker.kind].weapon;
  if (raw <= 0 || weapon === null) return 0;
  const percent = DAMAGE_PERCENT[weapon][DEFINITIONS[target.kind].armor];
  return Math.max(1, Math.floor((raw * percent + 50) / 100));
}
