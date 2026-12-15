import {
  TILE,
  type Entity,
  type GameCommand,
  type GameState,
  type PlayerId,
  type Point,
} from "@bac/shared";
import {
  DEFINITIONS,
  HEADQUARTERS_CLEARANCE_TILES,
  TRENCH_COST,
  tileCenter,
} from "@bac/content";
import {
  distance,
  findPath,
  footprintCovers,
  inBuildArea,
  inVantageBuildRadius,
  isEntrenched,
  nearestWalkable,
  other,
  tileOf,
  validateCommand,
  walkable,
} from "@bac/simulation";
import type { DifficultyProfile } from "./profiles";

/**
 * Defensive trenches sit in a short band around the home headquarters (in
 * tiles): close enough that home infantry fights from them as the enemy arrives,
 * but clear of the headquarters' own exit ring. Unlike mines, which go far out
 * on the enemy's route (see MINE_RING_TILES), these are the last line of cover.
 */
export const TRENCH_RING_TILES = { min: 3.5, max: 6.5 } as const;

/** Defensive trenches stay at least this many tiles apart. */
export const TRENCH_SPACING_TILES = 2;

export interface TrenchPlan {
  commands: GameCommand[];
  /** Credits remaining after a trench is ordered (unchanged if none). */
  creditsLeft: number;
}

/** A Sentinel kind that can dig a trench (matches the dig-trench command). */
const canDig = (e: Entity) =>
  e.kind === "soldier" || e.kind === "shielded-sentinel";

/**
 * Whether a seen enemy is within `unit`'s weapon range, where an idle unit
 * fires on its own: such a Sentinel is fighting, so it is not sent to dig.
 */
const inCombat = (
  seen: Readonly<GameState>,
  playerId: PlayerId,
  unit: Entity,
) =>
  seen.entities.some(
    (e) =>
      e.owner !== playerId &&
      e.health > 0 &&
      distance(e, unit) <= (DEFINITIONS[unit.kind].weapon?.range ?? 0),
  );

type Tile = { tileX: number; tileY: number };

/**
 * Whether `tile` may take one of `playerId`'s defensive trenches, apart from
 * credits, the trench limit and command validation: inside the defensive ring
 * around the home `hq`, clear of the headquarters' exit ring, on walkable
 * ground, not near a vantage point, not in the enemy's build area, and
 * `TRENCH_SPACING_TILES` from each tile in `taken`.
 */
function isTrenchSite(
  seen: Readonly<GameState>,
  playerId: PlayerId,
  hq: Entity,
  tile: Tile,
  taken: readonly Tile[],
): boolean {
  const ring = distance(tileCenter(tile.tileX, tile.tileY), hq) / TILE;
  return (
    ring >= TRENCH_RING_TILES.min &&
    ring <= TRENCH_RING_TILES.max &&
    !footprintCovers(
      hq as Entity & { kind: "headquarters" },
      tile.tileX,
      tile.tileY,
      HEADQUARTERS_CLEARANCE_TILES,
    ) &&
    walkable(seen as GameState, tile.tileX, tile.tileY) &&
    !inVantageBuildRadius(seen, tile.tileX, tile.tileY) &&
    !inBuildArea(seen, other(playerId), tile.tileX, tile.tileY) &&
    taken.every(
      (s) =>
        Math.hypot(s.tileX - tile.tileX, s.tileY - tile.tileY) >=
        TRENCH_SPACING_TILES,
    )
  );
}

/**
 * Defensive trench sites on the enemy's ground route to the home `hq` (see
 * `isTrenchSite`), ordered as the route runs (enemy side first), so the first
 * trench meets an attacker on the outer edge of the defensive band. Sites keep
 * their spacing from each other and from `playerId`'s own trenches.
 */
export function trenchSites(
  seen: Readonly<GameState>,
  playerId: PlayerId,
  hq: Entity,
  enemy: Point,
): Tile[] {
  // The enemy headquarters is a building, so the route starts beside it.
  const start = nearestWalkable(seen as GameState, enemy);
  const route = start ? findPath(seen as GameState, start, hq) : [];
  const own: Tile[] = seen.trenches.filter((t) => t.owner === playerId);
  const sites: Tile[] = [];
  for (const point of route) {
    const tile = tileOf(point);
    if (isTrenchSite(seen, playerId, hq, tile, [...own, ...sites]))
      sites.push(tile);
  }
  return sites;
}

/**
 * The opponent's defensive trenches (#598): with surplus credits and enough
 * fighters, an idle home Sentinel walks to the next free site on the enemy's
 * approach and digs a trench there with the ordinary dig-trench command, giving
 * the home infantry cover where the attack lands. It never spends below the
 * surplus, never exceeds `profile.maxTrenches`, and digs nothing while its base
 * is threatened (a defender is not pulled out of a fight). Stateless: each
 * decision derives the plan from the observed state, so snapshots and replays
 * continue identically.
 */
export function planTrenches(
  seen: Readonly<GameState>,
  playerId: PlayerId,
  hq: Entity,
  enemy: Point,
  fighters: readonly Entity[],
  busy: ReadonlySet<number>,
  profile: DifficultyProfile,
  creditsAvailable: number,
  underThreat: boolean,
): TrenchPlan {
  const none = { commands: [], creditsLeft: creditsAvailable };
  if (
    profile.maxTrenches === 0 ||
    underThreat ||
    fighters.length < profile.minFightersForTrenches
  )
    return none;
  const placed = seen.trenches.filter((t) => t.owner === playerId).length;
  const queued = seen.commands.filter(
    (c) => c.playerId === playerId && c.type === "dig-trench",
  ).length;
  if (placed + queued >= profile.maxTrenches) return none;

  // Keep a Sentinel's price in hand while nothing is queued, as a tower does.
  const buffer = hq.queue.length > 0 ? 0 : DEFINITIONS.soldier.cost;
  if (creditsAvailable < TRENCH_COST + buffer) return none;

  // Only an idle Sentinel out of combat can dig or be sent to a site, so
  // without one there is nothing to plan (and no route to look up).
  const mayDig = fighters.filter((e) => canDig(e) && !busy.has(e.id));
  const diggers = mayDig.filter((e) => !inCombat(seen, playerId, e));
  if (!diggers.some((e) => e.order.type === "idle")) return none;

  const sites = trenchSites(seen, playerId, hq, enemy);
  const site = sites[0];
  if (!site) return none;
  const target = tileCenter(site.tileX, site.tileY);
  const base = { playerId, tick: seen.tick };

  // Only a Sentinel standing on the exact site tile digs it, so once the trench
  // is dug it is already standing in it and gains the cover. Digging from an
  // adjacent tile is legal but would leave the trench empty, so it is not done.
  // validateCommand is the safety net: it re-checks the site and the limit, so
  // an invalid dig is never queued.
  const onSite = diggers.find((e) => {
    if (e.order.type !== "idle") return false;
    const at = tileOf(e);
    if (at.tileX !== site.tileX || at.tileY !== site.tileY) return false;
    const command: GameCommand = {
      ...base,
      type: "dig-trench",
      sentinelId: e.id,
      tileX: site.tileX,
      tileY: site.tileY,
    };
    return validateCommand(seen as GameState, command).ok;
  });
  if (onSite) {
    const command: GameCommand = {
      ...base,
      type: "dig-trench",
      sentinelId: onSite.id,
      tileX: site.tileX,
      tileY: site.tileY,
    };
    return {
      commands: [command],
      creditsLeft: creditsAvailable - TRENCH_COST,
    };
  }

  // A Sentinel already on its way keeps going.
  const walking = mayDig.some(
    (e) =>
      e.order.type === "move" &&
      distance(e.order.destination, target) < TILE / 2,
  );
  if (walking) return none;

  // Send the nearest idle home Sentinel to the site.
  const idleHome = diggers
    .filter(
      (e) =>
        e.order.type === "idle" &&
        !isEntrenched(seen, e) &&
        distance(e, hq) < TRENCH_RING_TILES.max * TILE + 2 * TILE,
    )
    .sort((a, b) => distance(a, target) - distance(b, target) || a.id - b.id);
  const digger = idleHome[0];
  if (!digger) return none;
  return {
    commands: [
      { ...base, type: "move", entityIds: [digger.id], destination: target },
    ],
    creditsLeft: creditsAvailable,
  };
}
