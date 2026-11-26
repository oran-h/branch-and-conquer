/**
 * Recon drones (#370): a headquarters ability that flies one pass along a
 * short route of waypoints the player chooses, giving temporary sight
 * through the fog. Numbers are a first balance trial.
 */

/** Credits for one launch. */
export const RECON_COST = 150;
/** Waypoints in a route: at least two, at most four. */
export const RECON_MIN_WAYPOINTS = 2;
export const RECON_MAX_WAYPOINTS = 4;
/** Distance flown per tick, in world units (3.6 tiles a second at 20 ticks a second). */
export const RECON_SPEED = 180;
/**
 * Ticks a recon drone stays in the air (15 s, about 54 tiles at full speed).
 * The pass ends at the last waypoint or when this runs out.
 */
export const RECON_ENDURANCE_TICKS = 300;
/** Hit points: four Sentinel shots bring it down, three do not. */
export const RECON_HEALTH = 40;
/**
 * Radius of its live sight, in world units. Enemies inside are observed
 * while it flies; nothing it sees is explored permanently.
 */
export const RECON_SIGHT = 4000;
