/** Ticks a completed Storm Beacon charges before each storm (3 minutes). */
export const STORM_CHARGE_TICKS = 3600;
/**
 * Ticks between calling a storm and its impact (3 s). The marked square is
 * visible to both players, so units can still scatter out of it.
 */
export const STORM_WARNING_TICKS = 60;
/** The storm strikes every tile within this many tiles of its centre (3×3). */
export const STORM_RADIUS_TILES = 1;
/**
 * Damage to every unit and building in the square, friend or foe. Kills any
 * troop and a Tank (450) in two storms; a headquarters (2400) loses about a
 * seventh, so a storm softens a base but cannot end the match alone.
 */
export const STORM_DAMAGE = 350;
