import {
  TERRAIN_RAMP,
  TILE,
  type Domain,
  type GameState,
  type Point,
} from "@bac/shared";
import { FOOTPRINT, terrainPassable, tileCenter } from "@bac/content";
import { blockedByStructure, isBuilding, tileOf } from "./buildings/occupancy";
import { canTraverseElevation } from "./topography";

/** Terrain codes (see `content/src/maps/terrain.ts`). */
const WATER = 2,
  BRIDGE = 3;

/**
 * Whether a terrain tile can be entered by a unit of `domain`: ground units
 * walk on open and bridge tiles, ships sail on water and under bridge tiles
 * (a bridge is painted over water, so the river stays one connected channel).
 */
function enterable(tile: number | undefined, domain: Domain): boolean {
  return domain === "water"
    ? tile === WATER || tile === BRIDGE
    : tile === TERRAIN_RAMP || (tile !== undefined && terrainPassable(tile));
}

/** Whether a ground unit can stand on tile (x, y). */
export function walkable(state: GameState, x: number, y: number): boolean {
  return canStand(state, "ground", x, y);
}

/** Whether a ship can sail on tile (x, y): water, or water under a bridge. */
export function navigable(state: GameState, x: number, y: number): boolean {
  return canStand(state, "water", x, y);
}

/** Whether a unit of `domain` can stand on tile (x, y). */
export function canStand(
  state: GameState,
  domain: Domain,
  x: number,
  y: number,
): boolean {
  const { width, height, terrain } = state.map;
  if (x < 0 || y < 0 || x >= width || y >= height) return false;
  if (!enterable(terrain[y * width + x], domain)) return false;
  return !blockedByStructure(state, x, y);
}

export function nearestWalkable(
  state: GameState,
  point: Point,
  domain: Domain = "ground",
): Point | null {
  const x = Math.max(
    0,
    Math.min(state.map.width - 1, Math.floor(point.x / TILE)),
  );
  const y = Math.max(
    0,
    Math.min(state.map.height - 1, Math.floor(point.y / TILE)),
  );
  for (
    let radius = 0;
    radius <= Math.max(state.map.width, state.map.height);
    radius++
  ) {
    let best: Point | null = null;
    let bestDistSq = Infinity;
    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== radius) continue;
        const distSq = dx * dx + dy * dy;
        if (distSq < bestDistSq && canStand(state, domain, x + dx, y + dy)) {
          bestDistSq = distSq;
          best = tileCenter(x + dx, y + dy);
        }
      }
    }
    if (best) return best;
  }
  return null;
}

/** Path cost of a straight and a diagonal step, as integers (√2 ≈ 1.4). */
const STRAIGHT = 10,
  DIAGONAL = 14;

/** Straight steps first, then diagonals, in a fixed order. */
const directions = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
  [1, -1],
  [1, 1],
  [-1, 1],
  [-1, -1],
] as const;

/** Reusable scratch buffers, so a search allocates nothing per call (#137). */
let scratchLen = 0;
let blockedBuf = new Uint8Array(0);
let parentsBuf = new Int32Array(0);
let costBuf = new Int32Array(0);
let closedBuf = new Uint8Array(0);

function ensureScratch(len: number) {
  if (len <= scratchLen) return;
  scratchLen = len;
  blockedBuf = new Uint8Array(len);
  parentsBuf = new Int32Array(len);
  costBuf = new Int32Array(len);
  closedBuf = new Uint8Array(len);
}

/**
 * The cheapest cost between two tiles with straight and diagonal steps and
 * nothing in the way. It never overestimates, so A* finds shortest paths.
 */
function octile(ax: number, ay: number, bx: number, by: number): number {
  const dx = Math.abs(ax - bx),
    dy = Math.abs(ay - by);
  return STRAIGHT * Math.max(dx, dy) + (DIAGONAL - STRAIGHT) * Math.min(dx, dy);
}

/**
 * A min-heap of open tiles ordered by estimated total cost, then by the
 * estimate to the goal, then by tile index, so ties always resolve the same
 * way and paths are deterministic.
 */
class OpenTiles {
  private readonly f: number[] = [];
  private readonly h: number[] = [];
  private readonly tile: number[] = [];
  get size(): number {
    return this.tile.length;
  }
  private less(i: number, j: number): boolean {
    return (
      this.f[i]! < this.f[j]! ||
      (this.f[i] === this.f[j] &&
        (this.h[i]! < this.h[j]! ||
          (this.h[i] === this.h[j] && this.tile[i]! < this.tile[j]!)))
    );
  }
  private swap(i: number, j: number): void {
    for (const list of [this.f, this.h, this.tile])
      [list[i], list[j]] = [list[j]!, list[i]!];
  }
  push(f: number, h: number, tile: number): void {
    this.f.push(f);
    this.h.push(h);
    this.tile.push(tile);
    let i = this.tile.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (!this.less(i, parent)) break;
      this.swap(i, parent);
      i = parent;
    }
  }
  pop(): number {
    const top = this.tile[0]!;
    const last = this.tile.length - 1;
    this.swap(0, last);
    this.f.pop();
    this.h.pop();
    this.tile.pop();
    let i = 0;
    for (;;) {
      const left = 2 * i + 1,
        right = left + 1;
      let smallest = i;
      if (left < this.tile.length && this.less(left, smallest)) smallest = left;
      if (right < this.tile.length && this.less(right, smallest))
        smallest = right;
      if (smallest === i) break;
      this.swap(i, smallest);
      i = smallest;
    }
    return top;
  }
}

/**
 * A deterministic shortest path with A*: straight and diagonal steps on the
 * tile grid. A diagonal step is allowed only when both tiles beside it are
 * walkable, so a unit never squeezes past the corner of a rock or building,
 * and every diagonal step could also be made as two straight steps (which
 * tiles are reachable is the same as with straight steps only).
 *
 * `occupied` tiles (units, when replanning around them) are avoided except
 * the destination, and a diagonal step never squeezes past one either.
 *
 * Building footprints are marked once per search and the search's arrays
 * are reused between calls (#137), so it allocates nothing per tile.
 */
export function findPath(
  state: GameState,
  from: Point,
  destination: Point,
  occupied = new Set<number>(),
  domain: Domain = "ground",
): Point[] {
  const goal = nearestWalkable(state, destination, domain);
  if (!goal) return [];
  const { width } = state.map;
  const endX = Math.floor(goal.x / TILE),
    endY = Math.floor(goal.y / TILE);
  const end = endY * width + endX;
  return searchPath(state, from, (tile) => tile === end, occupied, domain, [
    end,
  ]);
}

/**
 * The cheapest path to whichever of `goals` (tile indices) is nearest, with
 * one search instead of one per goal (#345). The heuristic is the octile
 * distance to the closest goal, so it stays admissible and the search stays
 * as narrow as a single-goal one. Equal-cost goals are settled by the
 * search's own deterministic tie-breaking.
 */
export function findPathToNearest(
  state: GameState,
  from: Point,
  goals: readonly number[],
  occupied = new Set<number>(),
  domain: Domain = "ground",
): Point[] {
  if (!goals.length) return [];
  const targets = new Set(goals);
  return searchPath(
    state,
    from,
    (tile) => targets.has(tile),
    occupied,
    domain,
    goals,
  );
}

/** Find the lowest-cost reachable tile center that satisfies the action. */
export function findPathTo(
  state: GameState,
  from: Point,
  accepts: (point: Point) => boolean,
  occupied = new Set<number>(),
  domain: Domain = "ground",
): Point[] {
  const { width } = state.map;
  return searchPath(
    state,
    from,
    (index) => accepts(tileCenter(index % width, Math.floor(index / width))),
    occupied,
    domain,
  );
}

function searchPath(
  state: GameState,
  from: Point,
  accepts: (index: number) => boolean,
  occupied: ReadonlySet<number>,
  domain: Domain,
  goals: readonly number[] = [],
): Point[] {
  const { width, height, terrain } = state.map;
  const start = Math.floor(from.y / TILE) * width + Math.floor(from.x / TILE);
  const heuristic = (x: number, y: number) => {
    let best = goals.length ? Infinity : 0;
    for (const goal of goals)
      best = Math.min(
        best,
        octile(x, y, goal % width, Math.floor(goal / width)),
      );
    return best;
  };
  const total = width * height;
  ensureScratch(total);
  // Building footprints, marked once: the same tiles `walkable` refuses.
  const blocked = blockedBuf;
  blocked.fill(0, 0, total);
  for (const entity of state.entities) {
    if (!isBuilding(entity)) continue;
    const { tileX, tileY } = tileOf(entity);
    const half = FOOTPRINT[entity.kind];
    for (
      let by = Math.max(0, tileY - half);
      by <= Math.min(height - 1, tileY + half);
      by++
    )
      for (
        let bx = Math.max(0, tileX - half);
        bx <= Math.min(width - 1, tileX + half);
        bx++
      )
        blocked[by * width + bx] = 1;
  }
  const passable = (x: number, y: number): boolean => {
    if (x < 0 || y < 0 || x >= width || y >= height) return false;
    const i = y * width + x;
    return enterable(terrain[i], domain) && blocked[i] === 0;
  };
  const cost = costBuf.fill(-1, 0, total);
  const parents = parentsBuf.fill(-1, 0, total);
  const done = closedBuf.fill(0, 0, total);
  const frontier = new OpenTiles();
  cost[start] = 0;
  frontier.push(heuristic(start % width, Math.floor(start / width)), 0, start);
  while (frontier.size) {
    const current = frontier.pop();
    if (done[current]) continue;
    done[current] = 1;
    if (
      (current !== start ||
        passable(start % width, Math.floor(start / width))) &&
      accepts(current)
    ) {
      if (current === start)
        return [tileCenter(start % width, Math.floor(start / width))];
      const path: Point[] = [];
      for (let cursor = current; cursor !== start; cursor = parents[cursor]!)
        path.push(tileCenter(cursor % width, Math.floor(cursor / width)));
      return path.reverse();
    }
    const x = current % width,
      y = Math.floor(current / width);
    for (const [dx, dy] of directions) {
      const nx = x + dx,
        ny = y + dy,
        next = ny * width + nx;
      if (!passable(nx, ny) || done[next]) continue;
      const diagonal = dx !== 0 && dy !== 0;
      // No squeezing past a corner: both tiles beside a diagonal step must be
      // open, and when replanning around units, not occupied either.
      if (
        diagonal &&
        (!passable(x + dx, y) ||
          !passable(x, y + dy) ||
          occupied.has(y * width + x + dx) ||
          occupied.has((y + dy) * width + x))
      )
        continue;
      if (domain === "ground" && !canTraverseElevation(state, x, y, nx, ny))
        continue;
      if (
        diagonal &&
        domain === "ground" &&
        (!canTraverseElevation(state, x, y, nx, y) ||
          !canTraverseElevation(state, nx, y, nx, ny) ||
          !canTraverseElevation(state, x, y, x, ny) ||
          !canTraverseElevation(state, x, ny, nx, ny))
      )
        continue;
      if (occupied.has(next) && !goals.includes(next)) continue;
      const step = cost[current]! + (diagonal ? DIAGONAL : STRAIGHT);
      if (cost[next] !== -1 && cost[next]! <= step) continue;
      cost[next] = step;
      parents[next] = current;
      const h = heuristic(nx, ny);
      frontier.push(step + h, h, next);
    }
  }
  return [];
}
