import {
  TILE,
  type Entity,
  type GameCommand,
  type GameState,
  type PlayerId,
  type Point,
} from "@bac/shared";
import { DEFINITIONS, MINE_COST, tileCenter } from "@bac/content";
import {
  distance,
  findPath,
  inBuildArea,
  inVantageBuildRadius,
  nearestWalkable,
  other,
  tileOf,
  validateCommand,
} from "@bac/simulation";
import type { DifficultyProfile } from "./profiles";

/**
 * Mines go on the enemy's ground route to the headquarters, this far from it
 * (in tiles): beyond the base itself, so attackers are hit before they reach
 * it, and inside the home area the opponent's idle fighters keep, so the
 * Sentinel that lays one stays at home.
 */
export const MINE_RING_TILES = { min: 7, max: 9.5 } as const;

/** Mines on the route stay at least this many tiles apart. */
export const MINE_SPACING_TILES = 2;

export interface MinePlan {
  commands: GameCommand[];
  /** Credits remaining after a mine is ordered (unchanged if none). */
  creditsLeft: number;
}

/** A Sentinel kind that can lay a mine. */
const canLay = (e: Entity) =>
  e.kind === "soldier" || e.kind === "shielded-sentinel";

/**
 * Whether a seen enemy is within `unit`'s weapon range, where an idle unit
 * fires on its own: such a Sentinel is fighting, so it is not sent away.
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
      distance(e, unit) <= DEFINITIONS[unit.kind].weapon!.range,
  );

type Tile = { tileX: number; tileY: number };

/**
 * Whether `tile` may take one of `playerId`'s mines, apart from credits and
 * the mine limit: inside the mine ring, not near a vantage point, not in the
 * enemy's build area, and `MINE_SPACING_TILES` from each tile in `taken`.
 */
function isMineSite(
  seen: Readonly<GameState>,
  playerId: PlayerId,
  hq: Entity,
  tile: Tile,
  taken: readonly Tile[],
): boolean {
  const ring = distance(tileCenter(tile.tileX, tile.tileY), hq) / TILE;
  return (
    ring >= MINE_RING_TILES.min &&
    ring <= MINE_RING_TILES.max &&
    !inVantageBuildRadius(seen, tile.tileX, tile.tileY) &&
    !inBuildArea(seen, other(playerId), tile.tileX, tile.tileY) &&
    taken.every(
      (s) =>
        Math.hypot(s.tileX - tile.tileX, s.tileY - tile.tileY) >=
        MINE_SPACING_TILES,
    )
  );
}

/**
 * Mine sites on the enemy's ground route to `hq` (see `isMineSite`), ordered
 * from the enemy side inwards, so the first mine meets an attacker first.
 * Sites keep their spacing from each other and from `playerId`'s own mines.
 */
export function mineSites(
  seen: Readonly<GameState>,
  playerId: PlayerId,
  hq: Entity,
  enemy: Point,
): Tile[] {
  // The enemy headquarters is a building, so the route starts beside it.
  const start = nearestWalkable(seen as GameState, enemy);
  const route = start ? findPath(seen as GameState, start, hq) : [];
  const own = seen.mines.filter((m) => m.owner === playerId);
  const sites: Tile[] = [];
  for (const point of route) {
    const tile = tileOf(point);
    if (isMineSite(seen, playerId, hq, tile, [...own, ...sites]))
      sites.push(tile);
  }
  return sites;
}

/**
 * The opponent's mines (#91): with surplus credits and enough fighters, an
 * idle Sentinel at home walks to the next free site on the enemy's route and
 * lays a mine there with the ordinary place-mine command. Mines stay hidden
 * from the player, as the player's are from the opponent. It never spends
 * below the surplus, never exceeds `profile.maxMines`, and lays nothing
 * while its base is threatened. Stateless: each decision derives the plan
 * from the observed state, so snapshots and replays continue identically.
 */
export function planMines(
  seen: Readonly<GameState>,
  playerId: PlayerId,
  hq: Entity,
  enemy: Point,
  fighters: readonly Entity[],
  busy: ReadonlySet<number>,
  profile: DifficultyProfile,
  creditsAvailable: number,
  underThreat: boolean,
): MinePlan {
  const none = { commands: [], creditsLeft: creditsAvailable };
  if (
    profile.maxMines === 0 ||
    underThreat ||
    fighters.length < profile.minFightersForMines
  )
    return none;
  const placed = seen.mines.filter((m) => m.owner === playerId).length;
  const queued = seen.commands.filter(
    (c) => c.playerId === playerId && c.type === "place-mine",
  ).length;
  if (placed + queued >= profile.maxMines) return none;

  // Keep a Sentinel's price in hand while nothing is queued, as a tower does.
  const buffer = hq.queue.length > 0 ? 0 : DEFINITIONS.soldier.cost;
  if (creditsAvailable < MINE_COST + buffer) return none;

  // Only an idle Sentinel out of combat can lay a mine or be sent to a site,
  // so without one there is nothing to plan (and no route to look up).
  const mayLay = fighters.filter((e) => canLay(e) && !busy.has(e.id));
  const layers = mayLay.filter((e) => !inCombat(seen, playerId, e));
  if (!layers.some((e) => e.order.type === "idle")) return none;

  const sites = mineSites(seen, playerId, hq, enemy);
  const site = sites[0];
  if (!site) return none;
  const target = tileCenter(site.tileX, site.tileY);
  const base = { playerId, tick: seen.tick };

  // A Sentinel already on its way keeps going. When it stands on the site,
  // or on a neighbouring tile that is also a site because another unit held
  // the first, it lays the mine.
  const own = seen.mines.filter((m) => m.owner === playerId);
  const onSite = layers.find((e) => {
    const at = tileOf(e);
    return (
      e.order.type === "idle" &&
      Math.max(
        Math.abs(at.tileX - site.tileX),
        Math.abs(at.tileY - site.tileY),
      ) <= 1 &&
      isMineSite(seen, playerId, hq, at, own)
    );
  });
  if (onSite) {
    const command: GameCommand = {
      ...base,
      type: "place-mine",
      sentinelId: onSite.id,
    };
    if (!validateCommand(seen as GameState, command).ok) return none;
    return { commands: [command], creditsLeft: creditsAvailable - MINE_COST };
  }
  const walking = mayLay.some(
    (e) =>
      e.order.type === "move" &&
      distance(e.order.destination, target) < TILE / 2,
  );
  if (walking) return none;
  const idleHome = layers
    .filter(
      (e) =>
        e.order.type === "idle" &&
        distance(e, hq) < MINE_RING_TILES.max * TILE + TILE,
    )
    .sort((a, b) => distance(a, target) - distance(b, target) || a.id - b.id);
  const layer = idleHome[0];
  if (!layer) return none;
  return {
    commands: [
      { ...base, type: "move", entityIds: [layer.id], destination: target },
    ],
    creditsLeft: creditsAvailable,
  };
}
