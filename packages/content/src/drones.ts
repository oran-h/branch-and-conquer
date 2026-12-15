import type { WeaponClass } from "@bac/shared";

/**
 * Strike drones (#159): a small renewable stock per player, launched from the
 * headquarters at a tile and exploding there. Numbers are a balance trial.
 */

/** Drones each player starts with. One, so an opening strike cannot erase
 * both starting Harvesters and the economy with them. */
export const DRONE_START_STOCK = 1;
/** Most drones a player can hold. */
export const DRONE_MAX_STOCK = 3;
/**
 * Ticks to earn another drone while below the maximum (1 minute). Playtests
 * found one every three minutes too rare to plan around; one a minute makes
 * drones a regular tool while the single opening drone still cannot erase
 * an economy.
 */
export const DRONE_RENEW_TICKS = 1200;
/** Distance flown per tick, in world units (a 30-tile flight is ~4 s). */
export const DRONE_SPEED = 360;
/**
 * Hit points of a drone in flight. Four Sentinel hits bring a low-flying
 * Strike Drone down, while dedicated Flak Trucks and Turrets intercept them
 * even faster; cannons and ground-attack Aircraft cannot (#159, #429).
 */
export const DRONE_HEALTH = 50;
/** Damage on the target tile, and on the eight tiles around it. */
export const DRONE_CENTER_DAMAGE = 120;
export const DRONE_EDGE_DAMAGE = 60;
/** Tiles from the target tile that the blast reaches (1 = a 3 x 3 area). */
export const DRONE_BLAST_TILES = 1;
/**
 * Weapons that can shoot a drone down in flight. Rifles track a fast, low
 * target; cannons (Tank, Artillery, Sniper Tower) cannot.
 */
export const DRONE_INTERCEPT_WEAPONS: readonly WeaponClass[] = Object.freeze([
  "rifle",
]);

/**
 * How far a drone in flight sees, in world units: its owner explores the
 * ground under and around it, so a strike shows what it hit.
 */
export const DRONE_VISION = 2500;
