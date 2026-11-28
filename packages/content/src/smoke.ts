import { TICKS_PER_SECOND, TILE } from "@bac/shared";

/**
 * Smoke Screen (#630): bought at the headquarters and laid on a tile. While
 * it lasts, a ground unit or building inside it and one outside it cannot
 * fire directly at each other, in either direction; both inside or both
 * outside fight as usual. It stops no movement, hides nothing from sight and
 * leaves area damage alone. Values are starting points tuned in play.
 */
export const SMOKE_SCREEN_COST = 100;
/** How long a cloud lasts, in ticks. */
export const SMOKE_SCREEN_TICKS = 15 * TICKS_PER_SECOND;
/** Ticks from laying one Smoke Screen until the same side may lay another. */
export const SMOKE_SCREEN_COOLDOWN_TICKS = 45 * TICKS_PER_SECOND;
/** A unit whose centre is this close to the cloud's centre is in the smoke. */
export const SMOKE_SCREEN_RADIUS = 2.5 * TILE;
