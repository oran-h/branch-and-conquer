/**
 * One destructible bridge span (#594): a 4-connected group of bridge tiles
 * found on the map when the match starts. It belongs to neither player.
 * At 0 health the span has collapsed and its tiles are water; the entry is
 * kept so saves, rendering and the supply-crate schedule still know where
 * the bridge stood.
 */
export interface BridgeSpan {
  /** 1..n in row-major order of each span's first tile. */
  id: number;
  /** Row-major tile indices (`y * width + x`), ascending. */
  tiles: number[];
  health: number;
  /** Integer world position of the span's centre, for events and aiming. */
  x: number;
  y: number;
}
