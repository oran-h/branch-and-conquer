import {
  TILE,
  type Battlefield,
  type BattlefieldId,
  type BridgeSpan,
  type SupplySite,
} from "@bac/shared";
import { createBattlefield } from "./verdant-divide";
import { TERRAIN_BRIDGE } from "./terrain";
import { FOOTPRINT } from "../buildings";
import { BATTLEFIELDS, DEFAULT_BATTLEFIELD } from "./index";

export type { SupplySite };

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

type FixedBattlefieldId = Exclude<BattlefieldId, "random">;

const LAYOUTS: Record<BattlefieldId, SupplyLayout> = {
  "tidal-reach": {
    centre: { tileX: 36, tileY: 23 },
    band: { minTileX: 20, maxTileX: 51 },
    headquartersDistance: 18,
  },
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
  // The first crate alternates between two open banks beyond the frozen lake.
  "alpine-spring": {
    centre: { tileX: 21, tileY: 5 },
    band: { minTileX: 11, maxTileX: 28 },
    headquartersDistance: 10,
  },
  // Random maps share Verdant Divide's 72x48 dimensions and HQ positions; their
  // actual region and centre tile are computed dynamically from the generated
  // terrain via `supplySitesFor(map)`.
  random: {
    centre: { tileX: 36, tileY: 23 },
    band: { minTileX: 20, maxTileX: 51 },
    headquartersDistance: 18,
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

const FIXED_SUPPLY_IDS: readonly FixedBattlefieldId[] = [
  "verdant-divide",
  "copper-spring",
  "alpine-spring",
];

/** Each fixed battlefield's supply sites, computed once from its map. */
export const SUPPLY_SITES: Readonly<
  Record<FixedBattlefieldId, Readonly<SupplySites>>
> = Object.freeze(
  Object.fromEntries(
    FIXED_SUPPLY_IDS.map((id) => {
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
  ) as Record<FixedBattlefieldId, SupplySites>,
);

/**
 * Picks the tile in `region` closest to the geometric centre of the map,
 * breaking ties in row-major order (`tileY`, then `tileX`).
 */
export function pickSupplyCentre(
  width: number,
  height: number,
  region: readonly Readonly<SupplySite>[],
): SupplySite {
  const midX = (width - 1) / 2;
  const midY = (height - 1) / 2;
  let centre = region[0]!;
  let bestDistSq = (centre.tileX - midX) ** 2 + (centre.tileY - midY) ** 2;
  for (const tile of region) {
    const distSq = (tile.tileX - midX) ** 2 + (tile.tileY - midY) ** 2;
    if (
      distSq < bestDistSq ||
      (distSq === bestDistSq &&
        (tile.tileY < centre.tileY ||
          (tile.tileY === centre.tileY && tile.tileX < centre.tileX)))
    ) {
      bestDistSq = distSq;
      centre = tile;
    }
  }
  return { tileX: centre.tileX, tileY: centre.tileY };
}

const isSiteRecord = (value: unknown): value is SupplySite => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const keys = Object.keys(value);
  if (keys.length !== 2) return false;
  const { tileX, tileY } = value as Record<string, unknown>;
  return (
    typeof tileX === "number" &&
    Number.isSafeInteger(tileX) &&
    typeof tileY === "number" &&
    Number.isSafeInteger(tileY)
  );
};

/**
 * Validates the serialized initial supply-drop catalogue carried on a
 * `"random"` battlefield snapshot: exact record shape, strict row-major order,
 * mid-band bounds, 3x3 open ground, deposit/HQ clearance, 180-degree half-turn
 * symmetry, and canonical centre selection.
 */
export function validateRandomSupplySites(map: Battlefield): void {
  const raw: unknown = map.supplySites;
  if (!raw || typeof raw !== "object" || Array.isArray(raw))
    throw new Error("Random battlefield is missing supply sites");
  const keys = Object.keys(raw);
  if (
    keys.length !== 2 ||
    !Object.hasOwn(raw, "centre") ||
    !Object.hasOwn(raw, "region")
  )
    throw new Error("Invalid supply sites shape");
  const { centre, region } = raw as Record<string, unknown>;
  if (!isSiteRecord(centre) || !Array.isArray(region) || region.length === 0)
    throw new Error("Invalid supply sites region");

  const { band, headquartersDistance } = LAYOUTS.random;
  const headquarters = headquartersTiles("random");
  // The catalogue was computed from the map's own crystal fields. A salvage
  // pile (#136) is added during play wherever a loaded Harvester is destroyed,
  // which may be on or beside a site, so it is not part of this check; restore
  // validates each pile separately (`restoreSalvagePiles`).
  const deposits = map.deposits
    .filter((d) => !d.salvage)
    .map((d) => ({
      tileX: Math.floor(d.x / TILE),
      tileY: Math.floor(d.y / TILE),
    }));
  const seen = new Set<number>();
  let prev: SupplySite | null = null;
  for (const item of region) {
    if (!isSiteRecord(item)) throw new Error("Invalid supply site entry");
    const { tileX, tileY } = item;
    if (
      prev &&
      (tileY < prev.tileY || (tileY === prev.tileY && tileX <= prev.tileX))
    )
      throw new Error("Supply sites must be strictly row-major");
    prev = item;
    if (
      tileX < band.minTileX ||
      tileX > band.maxTileX ||
      tileY < EDGE_MARGIN ||
      tileY > map.height - 1 - EDGE_MARGIN
    )
      throw new Error(`Supply site ${tileX},${tileY} is outside the drop band`);
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (map.terrain[(tileY + dy) * map.width + (tileX + dx)] !== 0)
          throw new Error(
            `Supply site ${tileX},${tileY} lacks a 3x3 open neighbourhood`,
          );
      }
    }
    if (deposits.some((d) => chebyshev(d, item) <= DEPOSIT_CLEARANCE))
      throw new Error(
        `Supply site ${tileX},${tileY} is too close to a deposit`,
      );
    if (headquarters.some((hq) => chebyshev(hq, item) < headquartersDistance))
      throw new Error(
        `Supply site ${tileX},${tileY} is too close to a headquarters`,
      );
    seen.add(tileY * map.width + tileX);
  }

  for (const item of region as SupplySite[]) {
    const mirrorKey =
      (map.height - 1 - item.tileY) * map.width + (map.width - 1 - item.tileX);
    if (!seen.has(mirrorKey))
      throw new Error(
        `Supply site ${item.tileX},${item.tileY} has no half-turn counterpart`,
      );
  }

  const expectedCentre = pickSupplyCentre(
    map.width,
    map.height,
    region as SupplySite[],
  );
  if (
    centre.tileX !== expectedCentre.tileX ||
    centre.tileY !== expectedCentre.tileY
  )
    throw new Error(
      `Supply centre ${centre.tileX},${centre.tileY} does not match region centre`,
    );
}

/**
 * Returns the immutable supply-drop catalogue for a battlefield.
 * Fixed maps use their static `SUPPLY_SITES` table; `"random"` maps carry
 * their initial `map.supplySites` catalogue in match state so later terrain
 * changes (such as Bulldozer clearing) never shift the schedule or diverge
 * across save/restore.
 */
export function supplySitesFor(map: Battlefield): Readonly<SupplySites> {
  const id = battlefieldOf(map);
  if (id !== "random") return SUPPLY_SITES[id];
  if (!map.supplySites)
    throw new Error("Generated battlefield is missing supplySites");
  return {
    width: map.width,
    height: map.height,
    centre: map.supplySites.centre,
    region: map.supplySites.region,
    headquarters: headquartersTiles(id),
  };
}

/** Pre-topography saves keep the crate schedule recorded on their original map. */
export const LEGACY_VERDANT_SUPPLY_REGION = freeze(
  supplyRegion(createBattlefield(false, false)),
);

const flatChannelRegion = freeze(supplyRegion(createBattlefield(false, true)));
const preChannelHillRegion = freeze(
  supplyRegion(createBattlefield(true, false)),
);

/**
 * The crossing at (22,16) distinguishes snapshots from before the canals
 * joined the river. That bridge can be destroyed (#594), so a tile of a
 * collapsed span in `bridges` still counts as the bridge it was: the crate
 * region never changes in the middle of a match or between save and load.
 */
export function verdantSupplyRegion(
  map: Battlefield,
  bridges: readonly Readonly<BridgeSpan>[] = [],
) {
  const crossing = 16 * map.width + 22;
  const hasChannels =
    map.terrain[crossing] === TERRAIN_BRIDGE ||
    bridges.some((span) => span.tiles.includes(crossing));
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
