import type { Battlefield, BattlefieldId, BridgeSpan } from "@bac/shared";
import {
  BATTLEFIELDS,
  DEFAULT_BATTLEFIELD,
  LEGACY_VERDANT_SUPPLY_REGION,
  SUPPLY_SITES,
  supplySitesFor,
  verdantSupplyRegion,
} from "@bac/content";

/**
 * A pure 32-bit integer hash of the match seed and a pair index (the
 * MurmurHash3 finaliser). It uses only integer operations, so every platform
 * computes the same value.
 */
function mix(seed: number, pair: number): number {
  let h = (seed ^ Math.imul(pair + 1, 0x9e3779b9)) >>> 0;
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/**
 * The tile drop `k` (0 is the first) of a match with `seed` lands on. The
 * first crate lands on the centre tile for an even seed and on its half-turn
 * mirror for an odd seed: neither tile is equally near both sides' starting
 * Sentinels, so alternating by seed gives each side the nearer first crate in
 * half of the matches. Later drops come in pairs: drop 2p + 1 lands on a
 * region tile chosen by hashing the seed with `p`, and drop 2p + 2 on its
 * half-turn mirror, so each side gets the nearer crate of a pair once. The
 * centre and region belong to `battlefield`; the site depends on the
 * battlefield, `seed` and `k` only. `bridges` are the match's bridge spans
 * (#594), so a destroyed bridge does not change the battlefield's region.
 */
export function supplyDropSite(
  seed: number,
  k: number,
  battlefield: BattlefieldId | Battlefield = DEFAULT_BATTLEFIELD,
  legacyVerdant = false,
  bridges: readonly Readonly<BridgeSpan>[] = [],
): { tileX: number; tileY: number } {
  const id =
    typeof battlefield === "string"
      ? battlefield
      : (battlefield.id ?? DEFAULT_BATTLEFIELD);
  const sites =
    id === "random"
      ? supplySitesFor(
          typeof battlefield === "string"
            ? BATTLEFIELDS.random.create(seed)
            : battlefield,
        )
      : SUPPLY_SITES[id];
  const { width, height, centre, region: currentRegion } = sites;
  let region = currentRegion;
  if (id === DEFAULT_BATTLEFIELD) {
    if (typeof battlefield !== "string")
      region = verdantSupplyRegion(battlefield, bridges);
    else if (legacyVerdant) region = LEGACY_VERDANT_SUPPLY_REGION;
  }
  const mirror = (tile: { tileX: number; tileY: number }) => ({
    tileX: width - 1 - tile.tileX,
    tileY: height - 1 - tile.tileY,
  });
  if (k === 0) return (seed >>> 0) % 2 === 0 ? { ...centre } : mirror(centre);
  const tile = region[mix(seed, (k - 1) >> 1) % region.length]!;
  return k % 2 === 1 ? { tileX: tile.tileX, tileY: tile.tileY } : mirror(tile);
}
