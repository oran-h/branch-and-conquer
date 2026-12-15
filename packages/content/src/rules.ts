import {
  DEPOSIT_TIERS,
  TERRAIN_BRIDGE,
  TERRAIN_SPARSE_FOREST,
  TERRAIN_MUD,
  TERRAIN_OPEN,
  type DepositTier,
  type ResourceDeposit,
} from "@bac/shared";

export const HARVEST_CAPACITY = 100;

export const HARVEST_AMOUNT = 10;

export const HARVEST_TICKS = 8;

/**
 * Credit yield percentage per crystal for each explicit deposit tier (#300).
 * Standard pays 1 credit/crystal (100/150/300 loads); Rich pays 1.5 credits/crystal
 * (15 credits per 10-crystal pickup, 150 per Harvester load, 450 per Heavy Harvester load).
 */
export const DEPOSIT_YIELD_PERCENT: Readonly<Record<DepositTier, number>> = {
  standard: 100,
  rich: 150,
};

export function isDepositTier(value: unknown): value is DepositTier {
  return (
    typeof value === "string" &&
    (DEPOSIT_TIERS as readonly string[]).includes(value)
  );
}

/** Explicit tier of a deposit, defaulting omitted legacy values to `"standard"`. */
export function depositTierOf(
  deposit: Pick<ResourceDeposit, "tier">,
): DepositTier {
  return deposit.tier ?? "standard";
}

/**
 * Integer credit value earned for mining `amount` crystals from `tier`.
 * Uses integer floor so summing partial pickups never exceeds the combined
 * yield of the total cargo (`floor(a * p/100) + floor(b * p/100) <= floor((a + b) * p/100)`).
 */
export function crystalCreditValue(
  amount: number,
  tier: DepositTier = "standard",
): number {
  if (amount <= 0) return 0;
  return Math.floor((amount * DEPOSIT_YIELD_PERCENT[tier]) / 100);
}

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

/**
 * Short HUD label for slowing terrain, or null on open ground. The slowdown
 * comes from the speed constants, so retuning them keeps the label true (#896).
 */
export function terrainLabel(tile: number): string | null {
  if (tile === TERRAIN_SPARSE_FOREST)
    return `In sparse forest (−${100 - FOREST_SPEED_PERCENT}% speed)`;
  if (tile === TERRAIN_MUD)
    return `In mud (−${100 - MUD_SPEED_PERCENT}% speed)`;
  return null;
}

/**
 * Camouflage (#321). A Sentinel standing idle next to a forest tile gathers
 * one camouflage for its side every CAMOUFLAGE_GATHER_TICKS, up to
 * CAMOUFLAGE_STOCK_LIMIT. Spending one hides up to CAMOUFLAGE_UNITS_PER_USE
 * selected Sentinels from the enemy for CAMOUFLAGE_TICKS, unless firing,
 * taking damage or an enemy unit within CAMOUFLAGE_REVEAL_DISTANCE reveals
 * them first. Starting values, to be tuned by playtesting.
 */
export const CAMOUFLAGE_GATHER_TICKS = 200;
export const CAMOUFLAGE_STOCK_LIMIT = 5;
export const CAMOUFLAGE_TICKS = 100;
export const CAMOUFLAGE_UNITS_PER_USE = 3;
export const CAMOUFLAGE_REVEAL_DISTANCE = 1000;
/** Ticks a Bulldozer spends working beside a clearable obstacle to remove it. */
export const OBSTACLE_CLEAR_TICKS = 60;

/** Terrain types that a Bulldozer can clear into open ground (rocks = 1). */
export function isClearableTerrain(tile: number): boolean {
  return tile === 1;
}
