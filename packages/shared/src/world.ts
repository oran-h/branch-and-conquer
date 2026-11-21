export const TICKS_PER_SECOND = 20;

export const TILE = 1000;

export const ELEVATION_VALLEY = -1;
export const ELEVATION_PLAIN = 0;
export const ELEVATION_HIGH_GROUND = 1;

export const TERRAIN_RAMP = 5;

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

export interface ResourceDeposit extends Point {
  id: number;
  amount: number;
}

export interface VantagePoint extends Point {
  id: number;
  name: string;
  tileX: number;
  tileY: number;
  radius: number;
}

export type BattlefieldId = "verdant-divide" | "copper-spring";

export interface Battlefield {
  /** Older Verdant Divide snapshots have no map identifier. */
  id?: BattlefieldId;
  width: number;
  height: number;
  terrain: number[];
  deposits: ResourceDeposit[];
  elevation?: number[];
  vantagePoints?: VantagePoint[];
}
