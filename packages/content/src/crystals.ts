/** Ticks between regrowth pulses of every crystal field that is not spent (5 s). */
export const CRYSTAL_REGROW_TICKS = 100;
/**
 * Crystals each field regains per pulse, up to its capacity: 600 a minute,
 * about 40% of what one Harvester mines, so fields recover between visits
 * but a busy field still runs dry.
 */
export const CRYSTAL_REGROW_AMOUNT = 50;
/** The first crystal bloom appears 3 minutes into the match. */
export const BLOOM_FIRST_TICK = 3600;
/** Further blooms appear every 2 minutes. */
export const BLOOM_INTERVAL_TICKS = 2400;
/** Crystals in each newly bloomed field. */
export const BLOOM_AMOUNT = 4000;
/** At most this many bloom pairs hold crystals at once. */
export const BLOOM_MAX_PAIRS = 2;
/** Blooms grow in the middle band of the map: this share of its width at each edge is left out. */
export const BLOOM_EDGE_SHARE = 0.3;
/**
 * The columns (inclusive) of the middle band where blooms grow on a map
 * `width` tiles wide. Symmetric about the centre, so a site's half-turn
 * mirror is in the band too; on the 40-tile map it is columns 12 to 27.
 */
export function bloomColumns(width: number): { min: number; max: number } {
  const min = Math.floor(width * BLOOM_EDGE_SHARE);
  return { min, max: width - 1 - min };
}
/** A bloom keeps at least this many tiles from every other crystal field. */
export const BLOOM_SPACING_TILES = 4;
