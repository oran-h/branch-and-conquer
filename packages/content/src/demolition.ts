import { TICKS_PER_SECOND, TILE } from "@bac/shared";

/**
 * Demolition Charge: a Headquarters ability that lands a timed charge on an
 * explored tile. It sits in the open with a visible fuse; an enemy ground unit
 * standing within defuse range when the fuse ends defuses it, so the defender
 * must commit a unit to the charge until it goes off; otherwise it detonates for
 * area damage to units and buildings alike (the headquarters is exempt, as with
 * the Airstrike and the Base Blast). Unlike the Strike Drone (instant on
 * contact) and the Airstrike (unavoidable), the target can answer this one, so
 * it pressures an exposed, lightly defended spot rather than a defended army.
 */

/** Credits a Demolition Charge costs to launch. */
export const DEMOLITION_COST = 250;

/** Ticks from landing until it detonates: the window the target has to react. */
export const DEMOLITION_FUSE_TICKS = 5 * TICKS_PER_SECOND;

/**
 * An enemy ground unit within this distance of the charge when the fuse ends
 * defuses it, so it fizzles instead of detonating.
 */
export const DEMOLITION_DEFUSE_RADIUS = 1.5 * TILE;

/** Everything (units and buildings) within this distance of a detonation is hit. */
export const DEMOLITION_BLAST_RADIUS = 2 * TILE;

/** Damage a detonation deals to each unit or building in its radius. */
export const DEMOLITION_DAMAGE = 120;
