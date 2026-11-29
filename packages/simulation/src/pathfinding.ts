import {
  TERRAIN_RAMP,
  TILE,
  type Domain,
  type Entity,
  type GameState,
  type Point,
} from "@bac/shared";
import {
  FOOTPRINT,
  GARRISON,
  domainOf,
  terrainPassable,
  terrainSpeedPercent,
  tileCenter,
} from "@bac/content";
import { structureAt, isBuilding, tileOf } from "./buildings/occupancy";
import { canEnterTrench, hasTrench } from "./systems/trenches";
import { canTraverseElevation } from "./topography";
import { garrisonAt } from "./garrisons/state";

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

function resolveTarget(
  target: Domain | Pick<Entity, "kind" | "owner"> = "ground",
): { domain: Domain; mover?: Pick<Entity, "kind" | "owner"> } {
  return typeof target === "string"
    ? { domain: target }
    : { domain: domainOf(target.kind), mover: target };
}

/** Whether a ground unit can stand on tile (x, y). */
export function walkable(
  state: GameState,
  x: number,
  y: number,
  mover?: Pick<Entity, "kind" | "owner">,
): boolean {
  return canStand(state, "ground", x, y, mover);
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
  mover?: Pick<Entity, "kind" | "owner">,
): boolean {
  const { width, height, terrain } = state.map;
  if (x < 0 || y < 0 || x >= width || y >= height) return false;
  if (!enterable(terrain[y * width + x], domain)) return false;
  if (structureAt(state, x, y) || garrisonAt(state, x, y)) return false;
  if (domain !== "water" && hasTrench(state, x, y))
    return mover !== undefined && canEnterTrench(state, mover, x, y);
  return true;
}

/**
 * Whether a search made for `from` breaks ties in the half-turn mirrored
 * order. The battlefields are point symmetric, so the second player's unit
 * scans, expands and breaks ties exactly like its twin on the other side
 * would, and neither side's paths lean toward a fixed compass direction
 * (#343). `from` is a unit for the searches units make for themselves.
 */
export function mirroredFor(from: object): boolean {
  return (from as { owner?: unknown }).owner === 1;
}

/**
 * The center of the standable tile nearest `point`. Equally near tiles are
 * decided in row-major order, or in the reverse order when `mirrored`.
 */
export function nearestWalkable(
  state: GameState,
  point: Point,
  target: Domain | Pick<Entity, "kind" | "owner"> = "ground",
  mirrored = false,
): Point | null {
  const { domain, mover } = resolveTarget(target);
  const flip = mirrored ? -1 : 1;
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
    for (let sy = -radius; sy <= radius; sy++) {
      for (let sx = -radius; sx <= radius; sx++) {
        if (Math.max(Math.abs(sx), Math.abs(sy)) !== radius) continue;
        const dx = flip * sx,
          dy = flip * sy;
        const distSq = dx * dx + dy * dy;
        if (
          distSq < bestDistSq &&
          canStand(state, domain, x + dx, y + dy, mover)
        ) {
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

// Fixed-point reciprocal speeds: ordinary ground is 100, slower ground costs
// more. An edge covers half of each endpoint tile, so sum the two weights.
// Cache by terrain code, not map identity: Bulldozers can change terrain.
const TRAVEL_SCALE = 100;
const OPEN_EDGE_SCALE = 2 * TRAVEL_SCALE;
const terrainCosts: number[] = [];

function terrainCost(tile: number): number {
  return (terrainCosts[tile] ??= Math.round(
    (100 * TRAVEL_SCALE) / terrainSpeedPercent(tile),
  ));
}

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
 * nothing in the way, at full terrain speed. Slower terrain only adds cost,
 * so this remains a lower bound for the estimated travel cost.
 */
function octile(ax: number, ay: number, bx: number, by: number): number {
  const dx = Math.abs(ax - bx),
    dy = Math.abs(ay - by);
  return (
    OPEN_EDGE_SCALE *
    (STRAIGHT * Math.max(dx, dy) + (DIAGONAL - STRAIGHT) * Math.min(dx, dy))
  );
}

/**
 * A min-heap of open tiles ordered by estimated total cost, then by the
 * estimate to the goal, then by tile index (highest first when mirrored),
 * so ties always resolve the same way and paths are deterministic.
 */
class OpenTiles {
  constructor(private readonly mirrored: boolean) {}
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
          (this.h[i] === this.h[j] &&
            (this.mirrored
              ? this.tile[i]! > this.tile[j]!
              : this.tile[i]! < this.tile[j]!))))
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
 * A deterministic A* path minimizing estimated terrain travel cost for ground
 * units (distance for ships). Base unit speed cancels between routes; weather,
 * elevation speed changes and traffic delays are not predicted. A diagonal
 * step is allowed only when both tiles beside it are
 * walkable, so a unit never squeezes past the corner of a rock or building,
 * and every diagonal step could also be made as two straight steps (which
 * tiles are reachable is the same as with straight steps only).
 *
 * `occupied` tiles (units, when replanning around them) are avoided except
 * the destination, and a diagonal step never squeezes past one either.
 *
 * Building footprints are marked once per search and the search's arrays
 * are reused between calls (#137), so it allocates nothing per tile.
 *
 * When `from` is a unit of the second player, every tie is broken in the
 * half-turn mirrored order (see `mirroredFor`).
 */
export function findPath(
  state: GameState,
  from: Point,
  destination: Point,
  occupied = new Set<number>(),
  target: Domain | Pick<Entity, "kind" | "owner"> = "ground",
): Point[] {
  const { domain, mover } = resolveTarget(target);
  const goal = nearestWalkable(state, destination, target, mirroredFor(from));
  if (!goal) return [];
  const { width } = state.map;
  const endX = Math.floor(goal.x / TILE),
    endY = Math.floor(goal.y / TILE);
  const end = endY * width + endX;
  return searchPath(
    state,
    from,
    (tile) => tile === end,
    occupied,
    domain,
    [end],
    mover,
  );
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
  mover?: Pick<Entity, "kind" | "owner">,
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
    mover,
  );
}

/** Find the lowest-cost reachable tile center that satisfies the action. */
export function findPathTo(
  state: GameState,
  from: Point,
  accepts: (point: Point) => boolean,
  occupied = new Set<number>(),
  target: Domain | Pick<Entity, "kind" | "owner"> = "ground",
): Point[] {
  const { domain, mover } = resolveTarget(target);
  const { width } = state.map;
  return searchPath(
    state,
    from,
    (index) => accepts(tileCenter(index % width, Math.floor(index / width))),
    occupied,
    domain,
    undefined,
    mover,
  );
}

function searchPath(
  state: GameState,
  from: Point,
  accepts: (index: number) => boolean,
  occupied: ReadonlySet<number>,
  domain: Domain,
  goals: readonly number[] = [],
  mover?: Pick<Entity, "kind" | "owner">,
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
  for (const building of state.garrisons ?? []) {
    if (building.health <= 0) continue;
    const x = Math.floor(building.x / TILE),
      y = Math.floor(building.y / TILE);
    for (let dy = -GARRISON.halfTiles; dy <= GARRISON.halfTiles; dy++)
      for (let dx = -GARRISON.halfTiles; dx <= GARRISON.halfTiles; dx++)
        blocked[(y + dy) * width + x + dx] = 1;
  }
  for (const trench of state.trenches) {
    if (
      domain !== "water" &&
      (!mover || !canEnterTrench(state, mover, trench.tileX, trench.tileY))
    )
      blocked[trench.tileY * width + trench.tileX] = 1;
  }
  const passable = (x: number, y: number): boolean => {
    if (x < 0 || y < 0 || x >= width || y >= height) return false;
    const i = y * width + x;
    return enterable(terrain[i], domain) && blocked[i] === 0;
  };
  const cost = costBuf.fill(-1, 0, total);
  const parents = parentsBuf.fill(-1, 0, total);
  const done = closedBuf.fill(0, 0, total);
  const mirrored = mirroredFor(from);
  const frontier = new OpenTiles(mirrored);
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
    const fromCost =
      domain === "ground" ? terrainCost(terrain[current] ?? 0) : TRAVEL_SCALE;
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
      const toCost =
        domain === "ground" ? terrainCost(terrain[next] ?? 0) : TRAVEL_SCALE;
      const step =
        cost[current]! + (diagonal ? DIAGONAL : STRAIGHT) * (fromCost + toCost);
      if (cost[next] !== -1 && cost[next]! <= step) continue;
      cost[next] = step;
      parents[next] = current;
      const h = heuristic(nx, ny);
      frontier.push(step + h, h, next);
    }
  }
  return [];
}
