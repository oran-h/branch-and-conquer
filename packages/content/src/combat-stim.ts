import type { EntityKind } from "@bac/shared";

/**
 * Combat Stim (#349): a paid boost that makes the player's selected ground
 * armed units fire 1.3x as often for a short time.
 *
 * The price of boosting one unit: a third of its own price, rounded to 5, at
 * most 100. Only these kinds can be boosted; the Attack Helicopter, the
 * Gunboat, buildings and unarmed units cannot.
 */
export const STIM_PRICES: Partial<Record<EntityKind, number>> = {
  soldier: 30,
  "shielded-sentinel": 50,
  medic: 40,
  "rpg-soldier": 50,
  grenadier: 50,
  tank: 100,
  artillery: 100,
};

/** How long a boost lasts: 10 seconds. */
export const STIM_TICKS = 200;

/**
 * A boosted unit's cooldown: 1.3x the fire rate means the cooldown times
 * 10/13, rounded up to whole ticks, so it is never faster than 1.3x.
 */
export function stimmedCooldown(cooldown: number): number {
  return Math.ceil((cooldown * 10) / 13);
}
