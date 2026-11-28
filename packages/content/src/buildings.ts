import type { BuildingKind, ConstructibleKind, EntityKind } from "@bac/shared";
import { DEFINITIONS } from "./units";

/** Buildings may be placed within this many tiles of their owner's headquarters. */
export const BUILD_RADIUS_TILES = 8;
/** Refineries may be placed this far from an active crystal deposit. */
export const REFINERY_RADIUS_TILES = 3;
/**
 * A Port needs a river bank, and the banks are far from the headquarters: on
 * Verdant Divide the nearest shore of the main river is about 21 tiles away
 * (none within the 8 tiles above). A first guess, to be tuned (#312).
 */
export const PORT_RADIUS_TILES = 24;

/** Gunboats one port keeps in service at most for the computer opponent. */
export const MAX_SHIPS_PER_PORT = 3;

/** How far from the headquarters a building of `kind` may be placed. */
export function buildRadius(kind: EntityKind): number {
  return kind === "port" ? PORT_RADIUS_TILES : BUILD_RADIUS_TILES;
}
/** Ticks a player must wait between building placements (20 s). */
export const BUILD_COOLDOWN_TICKS = 400;
/** Ticks over which a repair restores health (10 s). */
export const REPAIR_TICKS = 200;
/** Ticks before the same building can be repaired again (30 s). */
export const REPAIR_COOLDOWN_TICKS = 600;
/** A full repair from zero costs this fraction of the building's price. */
export const REPAIR_COST_RATIO = 0.5;

/** Credits to restore `missing` health to a building of `kind`. */
export function repairCost(kind: EntityKind, missing: number): number {
  const def = DEFINITIONS[kind];
  return Math.ceil((def.cost * REPAIR_COST_RATIO * missing) / def.health);
}

/** Placements may not touch the headquarters footprint or its exit ring. */
export const HEADQUARTERS_CLEARANCE_TILES = 2;

/**
 * Half-size of each building's square footprint in tiles: 1 blocks 3×3
 * tiles around the building's tile, 0 blocks only its own tile.
 */
export const FOOTPRINT: Record<BuildingKind, number> = {
  headquarters: 1,
  turret: 0,
  "sniper-tower": 0,
  wall: 0,
  "iron-dome": 0,
  refinery: 0,
  "observation-tower": 0,
  "crystal-extractor": 0,
  "tunnel-entrance": 0,
  port: 0,
  "reinforcement-outpost": 0,
  "storm-beacon": 1,
};

/** Most of a building kind one player may own at once, including sites. */
export const BUILD_LIMIT: Partial<Record<BuildingKind, number>> = {
  "storm-beacon": 1,
};

export function isBuildingKind(kind: EntityKind): kind is BuildingKind {
  return DEFINITIONS[kind].category === "building";
}

export const CONSTRUCTIBLE_KINDS = (
  Object.keys(DEFINITIONS) as EntityKind[]
).filter(
  (kind): kind is ConstructibleKind =>
    isBuildingKind(kind) &&
    kind !== "headquarters" &&
    kind !== "tunnel-entrance",
);

export function isConstructibleKind(
  value: unknown,
): value is ConstructibleKind {
  return (
    typeof value === "string" &&
    CONSTRUCTIBLE_KINDS.includes(value as ConstructibleKind)
  );
}
