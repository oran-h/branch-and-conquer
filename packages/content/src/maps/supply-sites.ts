import { TILE, type Battlefield, type BattlefieldId } from "@bac/shared";
import { createBattlefield } from "./verdant-divide";
import { TERRAIN_BRIDGE } from "./terrain";
import { FOOTPRINT } from "../buildings";
import { BATTLEFIELDS, DEFAULT_BATTLEFIELD } from "./index";

export interface SupplySite {
  tileX: number;
  tileY: number;
}

/** How one battlefield chooses the tiles its crates may land on. */
interface SupplyLayout {
  /**
   * The first crate's tile for an even seed; odd seeds use its half-turn
   * mirror. Neither tile of the pair is equally near both sides on a map
   * with an even width and height, so alternating by seed evens it out.
   */
  centre: Readonly<SupplySite>;
  /** The band of columns later crates may land in. */
  band: { minTileX: number; maxTileX: number };
  /** Minimum Chebyshev distance from each headquarters' centre tile. */
  headquartersDistance: number;
}

const LAYOUTS: Record<BattlefieldId, SupplyLayout> = {
  // Red's nearest starting Sentinel is 26 steps from (36,23) and Blue's 27,
  // and the other way round for the mirror (35,24). (On the earlier 40x28
  // map, with the first crate always on the tile nearer to Red, Red took it
  // in 24 of 24 computer-vs-computer matches.)
  "verdant-divide": {
    centre: { tileX: 36, tileY: 23 },
    band: { minTileX: 20, maxTileX: 51 },
    headquartersDistance: 18,
  },
  // The middle of Copper Spring is a lake, and the tiles beside it are
  // within ten tiles of a headquarters, so the first crate lands on a shelf:
  // (17,5) on the northern one, (22,22) on the southern. Red's nearest
  // starting Sentinel is 14 steps from (17,5) and Blue's 15, and the other
  // way round for (22,22).
  "copper-spring": {
    centre: { tileX: 17, tileY: 5 },
    band: { minTileX: 11, maxTileX: 28 },
    headquartersDistance: 10,
  },
};

/** Rows this close to the top or bottom edge are left out. */
const EDGE_MARGIN = 2;
/** Tiles within this Chebyshev distance of a deposit are left out. */
const DEPOSIT_CLEARANCE = 2;

/** The battlefield a map belongs to; Verdant Divide's map carries no id. */
export const battlefieldOf = (map: Battlefield): BattlefieldId =>
  map.id ?? DEFAULT_BATTLEFIELD;

const chebyshev = (a: SupplySite, b: SupplySite) =>
  Math.max(Math.abs(a.tileX - b.tileX), Math.abs(a.tileY - b.tileY));

const freeze = (tiles: readonly SupplySite[]) =>
  Object.freeze(tiles.map((t) => Object.freeze({ ...t })));

/**
 * Headquarters tiles `createGame` places on a battlefield. The map does not
 * carry them, so the region and site validation need them separately.
 */
export function headquartersTiles(
  battlefield: BattlefieldId,
): readonly Readonly<SupplySite>[] {
  return freeze(
    BATTLEFIELDS[battlefield].headquarters.map(([tileX, tileY]) => ({
      tileX,
      tileY,
    })),
  );
}

/**
 * The tiles later crates may land on, in row-major order: open tiles whose
 * 3x3 neighbourhood is open, inside the battlefield's band of columns, at
 * least `EDGE_MARGIN` rows from the top and bottom, with no crystal deposit
 * within `DEPOSIT_CLEARANCE` tiles and at least the battlefield's headquarters
 * distance from every headquarters. On a half-turn symmetric map the result
 * is closed under the half turn.
 */
export function supplyRegion(
  map: Battlefield,
  headquarters: readonly Readonly<SupplySite>[] = headquartersTiles(
    battlefieldOf(map),
  ),
): SupplySite[] {
  const { band, headquartersDistance } = LAYOUTS[battlefieldOf(map)];
  const open = (x: number, y: number) =>
    x >= 0 &&
    y >= 0 &&
    x < map.width &&
    y < map.height &&
    map.terrain[y * map.width + x] === 0;
  const deposits = map.deposits.map((d) => ({
    tileX: Math.floor(d.x / TILE),
    tileY: Math.floor(d.y / TILE),
  }));
  const region: SupplySite[] = [];
  for (let tileY = EDGE_MARGIN; tileY <= map.height - 1 - EDGE_MARGIN; tileY++)
    for (let tileX = band.minTileX; tileX <= band.maxTileX; tileX++) {
      const tile = { tileX, tileY };
      let clear = true;
      for (let dy = -1; dy <= 1 && clear; dy++)
        for (let dx = -1; dx <= 1 && clear; dx++)
          clear = open(tileX + dx, tileY + dy);
      if (
        clear &&
        deposits.every((d) => chebyshev(d, tile) > DEPOSIT_CLEARANCE) &&
        headquarters.every((hq) => chebyshev(hq, tile) >= headquartersDistance)
      )
        region.push(tile);
    }
  return region;
}

/** Everything a battlefield's crates need: its size, first tile and region. */
export interface SupplySites {
  width: number;
  height: number;
  centre: Readonly<SupplySite>;
  /** Row-major; later crates index it with the seed hash, so the order is part of the schedule. */
  region: readonly Readonly<SupplySite>[];
  headquarters: readonly Readonly<SupplySite>[];
}

/** Each battlefield's supply sites, computed once from its map. */
export const SUPPLY_SITES: Readonly<
  Record<BattlefieldId, Readonly<SupplySites>>
> = Object.freeze(
  Object.fromEntries(
    (Object.keys(LAYOUTS) as BattlefieldId[]).map((id) => {
      const map = BATTLEFIELDS[id].create();
      return [
        id,
        Object.freeze({
          width: map.width,
          height: map.height,
          centre: Object.freeze({ ...LAYOUTS[id].centre }),
          region: freeze(supplyRegion(map)),
          headquarters: headquartersTiles(id),
        }),
      ];
    }),
  ) as Record<BattlefieldId, SupplySites>,
);

/** Pre-topography saves keep the crate schedule recorded on their original map. */
export const LEGACY_VERDANT_SUPPLY_REGION = freeze(
  supplyRegion(createBattlefield(false, false)),
);

const flatChannelRegion = freeze(supplyRegion(createBattlefield(false, true)));
const preChannelHillRegion = freeze(
  supplyRegion(createBattlefield(true, false)),
);

/** The permanent crossing at (22,16) distinguishes snapshots from before the canals joined the river. */
export function verdantSupplyRegion(map: Battlefield) {
  const hasChannels = map.terrain[16 * map.width + 22] === TERRAIN_BRIDGE;
  if (!map.vantagePoints?.length)
    return hasChannels ? flatChannelRegion : LEGACY_VERDANT_SUPPLY_REGION;
  return hasChannels
    ? SUPPLY_SITES["verdant-divide"].region
    : preChannelHillRegion;
}

/** Verdant Divide's values, kept by name for the existing tests and docs. */
export const VERDANT_DIVIDE_HEADQUARTERS_TILES =
  SUPPLY_SITES["verdant-divide"].headquarters;
export const SUPPLY_CENTRE = SUPPLY_SITES["verdant-divide"].centre;
export const VERDANT_DIVIDE_SUPPLY_REGION =
  SUPPLY_SITES["verdant-divide"].region;

/**
 * Throws unless every site is a whole, in-bounds, open tile that is not a
 * crystal deposit and not inside a headquarters footprint or its exit ring,
 * and the list is non-empty and closed under the half turn.
 */
export function validateSupplySites(
  map: Battlefield,
  sites: readonly Readonly<SupplySite>[],
  headquarters: readonly Readonly<SupplySite>[] = headquartersTiles(
    battlefieldOf(map),
  ),
): void {
  if (sites.length === 0) throw new Error("No supply drop sites");
  const ring = FOOTPRINT.headquarters + 1;
  for (const { tileX, tileY } of sites) {
    const name = `Supply site ${tileX},${tileY}`;
    if (
      !Number.isInteger(tileX) ||
      !Number.isInteger(tileY) ||
      tileX < 0 ||
      tileY < 0 ||
      tileX >= map.width ||
      tileY >= map.height
    )
      throw new Error(`${name} is not a tile on the map`);
    if (map.terrain[tileY * map.width + tileX] !== 0)
      throw new Error(`${name} is not open ground`);
    if (
      map.deposits.some(
        (d) =>
          Math.floor(d.x / TILE) === tileX && Math.floor(d.y / TILE) === tileY,
      )
    )
      throw new Error(`${name} is a crystal deposit`);
    if (
      headquarters.some(
        (hq) =>
          Math.max(Math.abs(hq.tileX - tileX), Math.abs(hq.tileY - tileY)) <=
          ring,
      )
    )
      throw new Error(`${name} blocks a headquarters or its exits`);
    if (
      !sites.some(
        (s) =>
          s.tileX === map.width - 1 - tileX &&
          s.tileY === map.height - 1 - tileY,
      )
    )
      throw new Error(`${name} has no half-turn counterpart`);
  }
}

/**
 * Throws unless the centre site is one of the region's tiles. The centre on
 * its own is not closed under the half turn, so it is checked by membership
 * in the validated region instead of by `validateSupplySites`. Because that
 * region is closed under the half turn, the centre's mirror, where the first
 * crate of odd seeds lands, is then in the region too.
 */
export function validateSupplyCentre(
  region: readonly Readonly<SupplySite>[],
  centre: Readonly<SupplySite>,
): void {
  if (!region.some((t) => t.tileX === centre.tileX && t.tileY === centre.tileY))
    throw new Error(
      `Supply centre ${centre.tileX},${centre.tileY} is not in the region`,
    );
}
