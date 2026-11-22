import { TICKS_PER_SECOND, TILE } from "@bac/shared";

/**
 * Base Blast: a once-per-match emergency blast around a player's
 * headquarters. First balance guess, to be tuned by playtesting (#219).
 */
/**
 * Radius of the danger zone around the headquarters, in world units. A unit
 * fires on the headquarters from its range plus the headquarters' radius
 * (1350) from its center: 4350 for a Sentinel, 4850 for a Tank and 5350 for
 * a Medic, so six tiles reach every besieger except Artillery. It is six and
 * a half so that units a few tiles out also get hurt when the opponent
 * reacts after 2.5 seconds: measured on a siege of 18 units 3 to 5 tiles out,
 * 6 tiles destroys 3 Sentinels, 6.5 destroys 8, and 7 or more destroys all 15
 * (an army wipe, not a broken siege).
 */
export const BASE_BLAST_RADIUS = 6.5 * TILE;
/**
 * The charge is visible to both players before it detonates, long enough
 * for a Tank (55 per tick) next to the headquarters to leave the zone.
 */
export const BASE_BLAST_CHARGE_TICKS = 4 * TICKS_PER_SECOND;
/** Damage to every unit inside the zone, of both players. */
export const BASE_BLAST_DAMAGE = 200;
/** The headquarters loses this share of its current health to start it. */
export const BASE_BLAST_HEALTH_SHARE = 0.25;
