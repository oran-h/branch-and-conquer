export const TICKS_PER_SECOND = 20;

export const TILE = 1000;

export const TERRAIN_OPEN = 0;
export const TERRAIN_ROCK = 1;
export const TERRAIN_LAKE = 2;
/** 3 is reserved for road tiles in the expanded map (#137). */
export const TERRAIN_FOREST = 4;
export const TERRAIN_RAMP = 5;
export const TERRAIN_BRIDGE = 3;
export const TERRAIN_SPARSE_FOREST = 6;
export const TERRAIN_MUD = 7;

export type TerrainKind =
  | typeof TERRAIN_OPEN
  | typeof TERRAIN_ROCK
  | typeof TERRAIN_LAKE
  | typeof TERRAIN_FOREST
  | typeof TERRAIN_RAMP
  | typeof TERRAIN_BRIDGE
  | typeof TERRAIN_SPARSE_FOREST
  | typeof TERRAIN_MUD;

export const ELEVATION_VALLEY = -1;
export const ELEVATION_PLAIN = 0;
export const ELEVATION_HIGH_GROUND = 1;

export const VANTAGE_BUILD_RADIUS_TILES = 3;
export const VANTAGE_CONTROL_RADIUS = 1500;
export const VANTAGE_AURA_RADIUS = 5000;
export const VANTAGE_RANGE_BONUS = 1000;
export const ELEVATION_RANGE_BONUS = 1000;
export const ELEVATION_UPHILL_RANGE_PENALTY = 500;

export type PlayerId = 0 | 1;

export interface Point {
  x: number;
  y: number;
}

export type DepositTier = "standard" | "rich";

export const DEPOSIT_TIERS: readonly DepositTier[] = ["standard", "rich"];

export interface ResourceDeposit extends Point {
  id: number;
  amount: number;
  /** The most crystals the field holds; it regrows toward this over time. */
  capacity: number;
  /** A field that bloomed during the match: it does not regrow and vanishes when spent. */
  bloom?: true;
  /** Explicit yield tier (#300); omitted in legacy snapshots defaults to `"standard"`. */
  tier?: DepositTier;
  /**
   * A salvage pile: the cargo a Harvester was carrying when it was destroyed.
   * Collected like any deposit, but only on an explicit harvest order, and
   * removed once empty. Absent on the map's own crystal fields.
   */
  salvage?: true;
  /**
   * Remaining credit value stored in a salvage pile that came from rich or mixed
   * cargo (#300 + #371). Omitted on standard-value piles and map crystal fields.
   */
  creditValue?: number;
}

export interface VantagePoint extends Point {
  id: number;
  name: string;
  tileX: number;
  tileY: number;
  radius: number;
}

export type BattlefieldId =
  | "verdant-divide"
  | "copper-spring"
  | "alpine-spring"
  | "random"
  | "tidal-reach";

export interface SupplySite {
  tileX: number;
  tileY: number;
}

export interface BattlefieldSupplySites {
  centre: SupplySite;
  /** Row-major; later crates index it with the seed hash, so the order is part of the schedule. */
  region: SupplySite[];
}

export interface Battlefield {
  /** Older Verdant Divide snapshots have no map identifier. */
  id?: BattlefieldId;
  /** Procedural generator version for `"random"` maps; omitted on fixed maps. */
  generatorVersion?: number;
  /**
   * Immutable initial supply-drop catalogue for `"random"` maps, serialized
   * with match state so later terrain changes (such as Bulldozer rock clearing)
   * never shift future drop schedules or invalidate an active crate.
   * Omitted on fixed maps, which use their static `SUPPLY_SITES` table.
   */
  supplySites?: BattlefieldSupplySites;
  cableCar?: { stations: [Point, Point] };
  width: number;
  height: number;
  terrain: number[];
  deposits: ResourceDeposit[];
  elevation?: number[];
  vantagePoints?: VantagePoint[];
}
