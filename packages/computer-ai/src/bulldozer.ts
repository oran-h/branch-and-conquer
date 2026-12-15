import {
  TILE,
  type Entity,
  type GameCommand,
  type GameState,
  type PlayerId,
  type Point,
} from "@bac/shared";
import { DEFINITIONS, isClearableTerrain, tileCenter } from "@bac/content";
import {
  distance,
  findPath,
  inBuildArea,
  nearestWalkable,
  other,
  validateCommand,
} from "@bac/simulation";
import type { DifficultyProfile } from "./profiles";

/**
 * Clearing a rock must shorten the ground route to the enemy by at least this
 * many tiles for a Bulldozer to be worth building: a small opening is not
 * worth the detour and the credits.
 */
export const BULLDOZER_IMPROVEMENT_TILES = 3;

/** Rocks this far (in tiles) from the straight line between the headquarters are considered on the approach corridor. */
export const BULLDOZER_CORRIDOR_TILES = 3;

/** At most this many corridor rocks are path-tested per decision, to bound cost. */
const MAX_CLEAR_CANDIDATES = 4;

export interface BulldozerPlan {
  commands: GameCommand[];
  /** Credits remaining after a Bulldozer is ordered (unchanged if none). */
  creditsLeft: number;
}

type Tile = { tileX: number; tileY: number };

/** Total length of a path in world units (0 for an empty path). */
function pathLength(path: readonly Point[]): number {
  let total = 0;
  for (let i = 1; i < path.length; i++)
    total += distance(path[i - 1]!, path[i]!);
  return total;
}

/** Perpendicular distance from point `p` to the segment `a`–`b`, in world units. */
function distanceToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return distance(p, a);
  let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  return distance(p, { x: a.x + t * dx, y: a.y + t * dy });
}

/**
 * Clearable rock tiles on the approach corridor between the home `hq` and the
 * `enemy` headquarters: near the straight line between them, clear of either
 * base's build area, ordered by nearness to the midpoint (the likeliest choke).
 * Capped so the path tests below stay bounded.
 */
function corridorRocks(
  seen: Readonly<GameState>,
  playerId: PlayerId,
  hq: Entity,
  enemy: Point,
): Tile[] {
  const { width, height, terrain } = seen.map;
  const a: Point = { x: hq.x, y: hq.y };
  const b = enemy;
  const mid: Point = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  const corridor = BULLDOZER_CORRIDOR_TILES * TILE;
  const rocks: { tile: Tile; toMid: number }[] = [];
  for (let tileY = 0; tileY < height; tileY++)
    for (let tileX = 0; tileX < width; tileX++) {
      if (!isClearableTerrain(terrain[tileY * width + tileX] ?? 0)) continue;
      const centre = tileCenter(tileX, tileY);
      if (distanceToSegment(centre, a, b) > corridor) continue;
      if (
        inBuildArea(seen, playerId, tileX, tileY) ||
        inBuildArea(seen, other(playerId), tileX, tileY)
      )
        continue;
      rocks.push({ tile: { tileX, tileY }, toMid: distance(centre, mid) });
    }
  rocks.sort((p, q) => p.toMid - q.toMid);
  return rocks.slice(0, MAX_CLEAR_CANDIDATES).map((r) => r.tile);
}

/**
 * The corridor rock whose removal shortens the home route to the enemy the
 * most, provided the gain clears `BULLDOZER_IMPROVEMENT_TILES`. Each candidate
 * is tested by running the path again on a copy of the terrain with that rock
 * opened, so a rock the route already skirts for free is never chosen.
 */
export function clearTarget(
  seen: Readonly<GameState>,
  playerId: PlayerId,
  hq: Entity,
  enemy: Point,
): Tile | undefined {
  const candidates = corridorRocks(seen, playerId, hq, enemy);
  if (candidates.length === 0) return undefined;
  const start = nearestWalkable(seen as GameState, { x: hq.x, y: hq.y });
  if (!start) return undefined;
  const base = findPath(seen as GameState, start, enemy);
  if (base.length === 0) return undefined;
  const baseLength = pathLength(base);
  const { width } = seen.map;

  let best: Tile | undefined;
  let bestGain = BULLDOZER_IMPROVEMENT_TILES * TILE;
  for (const rock of candidates) {
    const terrain = seen.map.terrain.slice();
    terrain[rock.tileY * width + rock.tileX] = 0;
    const opened: GameState = { ...seen, map: { ...seen.map, terrain } };
    const path = findPath(opened, start, enemy);
    if (path.length === 0) continue;
    const gain = baseLength - pathLength(path);
    if (gain >= bestGain) {
      best = rock;
      bestGain = gain;
    }
  }
  return best;
}

/**
 * The opponent's Bulldozer (#601): the Hard opponent builds a single Bulldozer
 * and clears a rock that is blocking its ground approach to the enemy, opening a
 * shorter attack lane. It builds one only when a corridor rock would actually
 * shorten the route (see `clearTarget`), never while its base is threatened, and
 * only up to `profile.maxBulldozers`. Stateless: each decision derives the plan
 * from the observed state, so snapshots and replays continue identically.
 */
export function planBulldozer(
  seen: Readonly<GameState>,
  playerId: PlayerId,
  hq: Entity,
  enemy: Point,
  fighters: readonly Entity[],
  profile: DifficultyProfile,
  creditsAvailable: number,
  underThreat: boolean,
): BulldozerPlan {
  const none = { commands: [], creditsLeft: creditsAvailable };
  if (profile.maxBulldozers === 0 || underThreat || fighters.length < 6)
    return none;
  const base = { playerId, tick: seen.tick };

  // An existing Bulldozer finishes its work: already clearing is left alone;
  // idle, it is sent to the next worthwhile rock.
  const bulldozer = seen.entities.find(
    (e) => e.owner === playerId && e.kind === "bulldozer" && e.health > 0,
  );
  if (bulldozer) {
    if (bulldozer.order.type !== "idle") return none;
    const rock = clearTarget(seen, playerId, hq, enemy);
    if (!rock) return none;
    const command: GameCommand = {
      ...base,
      type: "clear-obstacle",
      entityIds: [bulldozer.id],
      tileX: rock.tileX,
      tileY: rock.tileY,
    };
    if (!validateCommand(seen as GameState, command).ok) return none;
    return { commands: [command], creditsLeft: creditsAvailable };
  }

  // None yet: build one only if a rock would really shorten the approach.
  const inQueue = hq.queue.filter((item) => item.kind === "bulldozer").length;
  const pending = seen.commands.filter(
    (c) =>
      c.playerId === playerId && c.type === "produce" && c.kind === "bulldozer",
  ).length;
  if (inQueue + pending >= profile.maxBulldozers) return none;
  // Keep a Sentinel's price in hand while nothing is queued, as a tower does.
  const buffer = hq.queue.length > 0 ? 0 : DEFINITIONS.soldier.cost;
  if (
    hq.queue.length >= profile.maxQueue ||
    creditsAvailable < DEFINITIONS.bulldozer.cost + buffer
  )
    return none;
  if (!clearTarget(seen, playerId, hq, enemy)) return none;
  const command: GameCommand = {
    ...base,
    type: "produce",
    headquartersId: hq.id,
    kind: "bulldozer",
  };
  if (!validateCommand(seen as GameState, command).ok) return none;
  return {
    commands: [command],
    creditsLeft: creditsAvailable - DEFINITIONS.bulldozer.cost,
  };
}
