import { TICKS_PER_SECOND, TILE } from "@bac/shared";

/**
 * Iron Curtain (#810): bought at the headquarters and cast on a tile. Every
 * unit and building of the caster whose centre is inside the circle takes
 * no damage while it lasts, yet keeps moving and fighting as usual, and a
 * protected building cannot be captured. Values are starting points to be
 * tuned in play.
 */
export const IRON_CURTAIN_COST = 600;
/** How long the protection lasts, in ticks. */
export const IRON_CURTAIN_TICKS = 10 * TICKS_PER_SECOND;
/** Ticks from casting one Iron Curtain until the same side may cast another. */
export const IRON_CURTAIN_COOLDOWN_TICKS = 180 * TICKS_PER_SECOND;
/** An entity whose centre is this close to the circle's centre is covered. */
export const IRON_CURTAIN_RADIUS = 3 * TILE;
