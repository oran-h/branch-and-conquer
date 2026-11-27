import type { Entity, GameState, Point } from "@bac/shared";
import {
  DAMAGE_PERCENT,
  DEFINITIONS,
  FRONT_ARC_DEGREES,
  REAR_ARC_DEGREES,
  TRENCH_COVER_PERCENT,
} from "@bac/content";
import { weaponDamage } from "./research";
import { isAirborne } from "./targeting";
import { isEntrenched } from "./systems/trenches";

/** Which side of a directionally armored unit a shot from `from` meets (#633). */
export type ArmorArc = "front" | "side" | "rear";

/**
 * The arc of `target`'s chassis that faces `from` (#633): the angle between
 * its chassis heading and the direction to `from`, within FRONT_ARC_DEGREES
 * of straight ahead for the front and REAR_ARC_DEGREES of straight behind
 * for the rear, the sides otherwise; a boundary counts as a side. Only
 * simulation state decides it.
 */
export function armorArc(target: Entity, from: Point): ArmorArc {
  const heading = target.hullFacing ?? target.facing;
  const toward = Math.atan2(from.y - target.y, from.x - target.x);
  const turn = Math.abs(
    ((((toward - heading) % (2 * Math.PI)) + 3 * Math.PI) % (2 * Math.PI)) -
      Math.PI,
  );
  const degrees = (turn * 180) / Math.PI;
  if (degrees < FRONT_ARC_DEGREES) return "front";
  if (degrees > 180 - REAR_ARC_DEGREES) return "rear";
  return "side";
}

/**
 * Damage one shot from `attacker` deals to `target`: the attacker's weapon
 * damage including research, scaled by the weapon/armor percentage, rounded
 * half up once and never below 1. Friendly infantry entrenched in a trench
 * receive cover reduction (TRENCH_COVER_PERCENT). Shields absorb the result
 * like any damage. Unarmed attackers deal 0. Mines and airstrikes do not use
 * this rule. A `direct` shot, a single shot at its target rather than a
 * splash, also meets directional armor (#633).
 */
export function shotDamage(
  state: Readonly<GameState>,
  attacker: Entity,
  target: Entity,
  direct = false,
): number {
  const def = DEFINITIONS[attacker.kind];
  const full = weaponDamage(state, attacker);
  // A secondary gun against flyers (the Attack Helicopter's chin gun).
  const raw =
    def.airDamagePercent !== undefined && isAirborne(target)
      ? Math.floor((full * def.airDamagePercent + 50) / 100)
      : full;
  const weapon = def.weapon;
  if (raw <= 0 || !weapon) return 0;
  const percent = DAMAGE_PERCENT[weapon.class][DEFINITIONS[target.kind].armor];
  // A direct shot at directional armor (#633): its arc's percentage joins
  // the weapon-versus-armor one and the product is rounded once.
  const directional = DEFINITIONS[target.kind].directionalArmor;
  const base =
    direct && directional
      ? Math.max(
          1,
          Math.floor(
            (raw * percent * directional[armorArc(target, attacker)] + 5000) /
              10000,
          ),
        )
      : Math.max(1, Math.floor((raw * percent + 50) / 100));
  if (isEntrenched(state, target)) {
    return Math.max(1, Math.floor((base * TRENCH_COVER_PERCENT + 50) / 100));
  }
  return base;
}
