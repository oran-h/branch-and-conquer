export const TICKS_PER_SECOND = 20;

export const TILE = 1000;

export type PlayerId = 0 | 1;

export interface Point {
  x: number;
  y: number;
}

export interface ResourceDeposit extends Point {
  id: number;
  amount: number;
  /** The most crystals the field holds; it regrows toward this over time. */
  capacity: number;
  /** A field that bloomed during the match: it does not regrow and vanishes when spent. */
  bloom?: true;
}

export interface Battlefield {
  width: number;
  height: number;
  terrain: number[];
  deposits: ResourceDeposit[];
}
