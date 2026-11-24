import {
  TERRAIN_BRIDGE,
  TERRAIN_SPARSE_FOREST,
  TERRAIN_MUD,
  TERRAIN_OPEN,
} from "@bac/shared";

export const HARVEST_CAPACITY = 100;

export const HARVEST_AMOUNT = 10;

export const HARVEST_TICKS = 8;

export const POPULATION_LIMIT = 60;

export const QUEUE_LIMIT = 5;

export const MINE_COST = 50;
export const MINE_DAMAGE = 45;
export const MINE_LIMIT = 4;

export const TRENCH_COST = 60;
export const TRENCH_LIMIT = 8;
/** Maximum tile distance from the digging Sentinel to the trench tile. */
export const TRENCH_RANGE_TILES = 2;
/** Percentage of incoming shot damage taken by infantry inside a friendly trench (35% reduction). */
export const TRENCH_COVER_PERCENT = 65;

/** Share of an entity's base (definition) price returned when it is sold at full health and shield. */
export const SELL_REFUND_RATIO = 0.5;

/**
 * How long a combat unit remembers the enemy that last shot it. While the
 * memory lasts, an idle or attack-moving unit with no enemy in its own range
 * closes in on that attacker. Longer than the slowest weapon's reload
 * (Artillery, 160 ticks), so a unit keeps answering a repeating attacker
 * but stops chasing one that has stopped firing at it.
 */
export const RETALIATION_TICKS = 200;

/** Harvest units (alive plus queued) an owner may hold before the price rises. */
export const BASE_PRICE_HARVESTERS = 2;

/** Credits added to a harvest unit's price for each one beyond the base count. */
export const HARVESTER_PRICE_STEP = 100;

/** Movement speed percentage for ground units moving through forest tiles. */
export const FOREST_SPEED_PERCENT = 70;
/** Movement speed percentage for ground units moving through mud tiles. */
export const MUD_SPEED_PERCENT = 55;

/** True for terrain tiles ground units can walk across (open, forest, mud). */
export function terrainPassable(tile: number): boolean {
  return (
    tile === TERRAIN_OPEN ||
    tile === TERRAIN_BRIDGE ||
    tile === TERRAIN_SPARSE_FOREST ||
    tile === TERRAIN_MUD
  );
}

/** Deterministic movement speed multiplier (percentage) for a terrain tile. */
export function terrainSpeedPercent(tile: number): number {
  if (tile === TERRAIN_SPARSE_FOREST) return FOREST_SPEED_PERCENT;
  if (tile === TERRAIN_MUD) return MUD_SPEED_PERCENT;
  return 100;
}

/** Short HUD label for slowing terrain, or null on open ground. */
export function terrainLabel(tile: number): string | null {
  if (tile === TERRAIN_SPARSE_FOREST) return "In sparse forest (−30% speed)";
  if (tile === TERRAIN_MUD) return "In mud (−45% speed)";
  return null;
}

/** Ticks a Bulldozer spends working beside a clearable obstacle to remove it. */
export const OBSTACLE_CLEAR_TICKS = 60;

/** Terrain types that a Bulldozer can clear into open ground (rocks = 1). */
export function isClearableTerrain(tile: number): boolean {
  return tile === 1;
}
