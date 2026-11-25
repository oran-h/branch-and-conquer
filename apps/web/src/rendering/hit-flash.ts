import type { BattleEvent } from "@bac/shared";
import { PRESENTATION } from "../art/presentation";
import { ROCKET_FLIGHT } from "./rocket-shot";
import { ROCKET_FLIGHT_TICKS } from "./rockets";

/** Ticks a hit target stays lit (#493). */
export const HIT_FLASH_TICKS = 3;

/**
 * Ticks after the shot before its drawn projectile reaches the target, so the
 * flash lands with the drawn hit. Every other weapon is drawn hitting on the
 * firing tick.
 */
function arrival(event: BattleEvent): number {
  const tracer = event.hit && PRESENTATION[event.hit.shooterKind].tracer;
  return tracer === "rocket"
    ? ROCKET_FLIGHT
    : tracer === "salvo"
      ? ROCKET_FLIGHT_TICKS
      : 0;
}

/**
 * Every entity a direct hit is lighting up now, with the flash strength from
 * 1 (just hit) down towards 0. A direct hit is a `shot` with a recorded
 * target, from any weapon; a target hit by several shots takes the newest.
 */
export function activeHitFlashes(
  events: readonly BattleEvent[],
  tick: number,
): Map<number, number> {
  const flashes = new Map<number, number>();
  for (const event of events) {
    if (event.type !== "shot" || !event.hit) continue;
    const age = tick - event.tick - arrival(event);
    if (age < 0 || age >= HIT_FLASH_TICKS) continue;
    const strength = 1 - age / HIT_FLASH_TICKS;
    const id = event.hit.targetId;
    flashes.set(id, Math.max(strength, flashes.get(id) ?? 0));
  }
  return flashes;
}

/**
 * The grey added to a hit sprite's colours: white at full strength, a soft
 * glow with reduced motion so nothing blinks hard.
 */
export function hitFlashTint(strength: number, reduced: boolean): number {
  const level = Math.round((reduced ? 0x50 : 0xff) * strength);
  return (level << 16) | (level << 8) | level;
}
