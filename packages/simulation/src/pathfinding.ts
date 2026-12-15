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
import {
  depositAt,
  isBuilding,
  structureAt,
  tileOf,
} from "./buildings/occupancy";
import { canEnterTrench, hasTrench } from "./systems/trenches";
import { activePontoonAt } from "./systems/pontoons";
import { canTraverseElevation, tileElevation } from "./topography";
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

/**
 * Whether a unit of `domain` can stand on tile (x, y). A crystal deposit with
 * crystals left is solid ground for nobody (#288): units walk around it and
 * mine from beside it.
 */
export function canStand(
  state: GameState,
  domain: Domain,
  x: number,
  y: number,
  mover?: Pick<Entity, "kind" | "owner">,
): boolean {
  const { width, height, terrain } = state.map;
  if (x < 0 || y < 0 || x >= width || y >= height) return false;
  const pontoon = state.pontoons?.length
    ? activePontoonAt(state, x, y)
    : undefined;
  if (pontoon) {
    if (domain === "water") return false;
    return !structureAt(state, x, y) && !garrisonAt(state, x, y);
  }
  if (!enterable(terrain[y * width + x], domain)) return false;
  if (structureAt(state, x, y) || garrisonAt(state, x, y)) return false;
  if (domain !== "water" && depositAt(state, x, y)) return false;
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
  return nearestWalkableWith(
    state,
    (nx, ny) => canStand(state, domain, nx, ny, mover),
    point,
    mirrored,
  );
}

function nearestWalkableWith(
  state: GameState,
  passable: Passable,
  point: Point,
  mirrored: boolean,
): Point | null {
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
        if (distSq < bestDistSq && passable(x + dx, y + dy)) {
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
const MAX_STAMP = 0xffff_ffff;
let scratchLen = 0;
let blockedStamp = 0;
let searchStamp = 0;
let blockedBuf = new Uint32Array(0);
let parentsBuf = new Int32Array(0);
let costBuf = new Int32Array(0);
let visitStampBuf = new Uint32Array(0);
let closedStampBuf = new Uint32Array(0);

function ensureScratch(len: number) {
  if (len <= scratchLen) return;
  scratchLen = len;
  blockedBuf = new Uint32Array(len);
  parentsBuf = new Int32Array(len);
  costBuf = new Int32Array(len);
  visitStampBuf = new Uint32Array(len);
  closedStampBuf = new Uint32Array(len);
  blockedStamp = 0;
  searchStamp = 0;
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
    const f = this.f,
      h = this.h,
      tile = this.tile;
    const fi = f[i]!,
      hi = h[i]!,
      ti = tile[i]!;
    f[i] = f[j]!;
    h[i] = h[j]!;
    tile[i] = tile[j]!;
    f[j] = fi;
    h[j] = hi;
    tile[j] = ti;
  }
  reset(): void {
    this.f.length = 0;
    this.h.length = 0;
    this.tile.length = 0;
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
  return pathToPoint(
    state,
    obstacleGrid(state, domain, mover),
    from,
    destination,
    occupied,
    target,
  );
}

/** `findPath` on a grid already marked for this search. */
function pathToPoint(
  state: GameState,
  passable: Passable,
  from: Point,
  destination: Point,
  occupied: ReadonlySet<number>,
  target: Domain | Pick<Entity, "kind" | "owner">,
): Point[] {
  const { domain } = resolveTarget(target);
  const goal = nearestWalkableWith(
    state,
    passable,
    destination,
    mirroredFor(from),
  );
  if (!goal) return [];
  const { width } = state.map;
  const endX = Math.floor(goal.x / TILE),
    endY = Math.floor(goal.y / TILE);
  const end = endY * width + endX;
  return searchPath(
    state,
    passable,
    from,
    (tile) => tile === end,
    occupied,
    domain,
    [end],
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
    obstacleGrid(state, domain, mover),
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
  target: Domain | Pick<Entity, "kind" | "owner"> = "ground",
): Point[] {
  const { domain, mover } = resolveTarget(target);
  return pathToArea(
    state,
    obstacleGrid(state, domain, mover),
    from,
    accepts,
    occupied,
    domain,
  );
}

/** `findPathTo` on a grid already marked for this search. */
function pathToArea(
  state: GameState,
  passable: Passable,
  from: Point,
  accepts: (point: Point) => boolean,
  occupied: ReadonlySet<number>,
  domain: Domain,
): Point[] {
  const { width } = state.map;
  return searchPath(
    state,
    passable,
    from,
    (index) => accepts(tileCenter(index % width, Math.floor(index / width))),
    occupied,
    domain,
  );
}

/** Whether a tile can be entered, for one search: `canStand` without the per-tile scans. */
type Passable = (x: number, y: number) => boolean;

/**
 * Marks building footprints, trenches the mover may not enter and, for
 * ground units, deposits with crystals left (#288) once into a reused
 * buffer (#137), and returns a check of the same tiles `canStand` accepts.
 * Valid until the next call.
 */
function obstacleGrid(
  state: GameState,
  domain: Domain,
  mover?: Pick<Entity, "kind" | "owner">,
): Passable {
  const { width, height, terrain } = state.map;
  const total = width * height;
  ensureScratch(total);
  if (blockedStamp >= MAX_STAMP) {
    blockedBuf.fill(0);
    blockedStamp = 1;
  } else {
    blockedStamp++;
  }
  const stamp = blockedStamp;
  // Building footprints, marked once with a monotonic stamp: the same tiles `walkable` refuses.
  const blocked = blockedBuf;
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
        blocked[by * width + bx] = stamp;
  }
  for (const building of state.garrisons ?? []) {
    if (building.health <= 0) continue;
    const x = Math.floor(building.x / TILE),
      y = Math.floor(building.y / TILE);
    for (let dy = -GARRISON.halfTiles; dy <= GARRISON.halfTiles; dy++)
      for (let dx = -GARRISON.halfTiles; dx <= GARRISON.halfTiles; dx++)
        blocked[(y + dy) * width + x + dx] = stamp;
  }
  for (const trench of state.trenches) {
    if (
      domain !== "water" &&
      (!mover || !canEnterTrench(state, mover, trench.tileX, trench.tileY))
    )
      blocked[trench.tileY * width + trench.tileX] = stamp;
  }
  // Deposits with crystals left, as `canStand` refuses them (#288).
  if (domain !== "water")
    for (const deposit of state.map.deposits) {
      if (deposit.amount <= 0) continue;
      const { tileX, tileY } = tileOf(deposit);
      if (tileX >= 0 && tileY >= 0 && tileX < width && tileY < height)
        blocked[tileY * width + tileX] = stamp;
    }
  return (x: number, y: number): boolean => {
    if (x < 0 || y < 0 || x >= width || y >= height) return false;
    const i = y * width + x;
    if (blocked[i] === stamp) return false;
    if (state.pontoons?.length && activePontoonAt(state, x, y)) {
      return domain !== "water";
    }
    return enterable(terrain[i], domain);
  };
}

const openPool: [OpenTiles, OpenTiles] = [
  new OpenTiles(false),
  new OpenTiles(true),
];
const openPoolActive: [boolean, boolean] = [false, false];

function searchPath(
  state: GameState,
  passable: Passable,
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
  if (searchStamp >= MAX_STAMP) {
    visitStampBuf.fill(0);
    closedStampBuf.fill(0);
    searchStamp = 1;
  } else {
    searchStamp++;
  }
  const stamp = searchStamp;
  const cost = costBuf;
  const parents = parentsBuf;
  const visitStamp = visitStampBuf;
  const closedStamp = closedStampBuf;
  const mirrored = mirroredFor(from);
  const poolIndex = mirrored ? 1 : 0;
  const pooled = !openPoolActive[poolIndex];
  const frontier = pooled ? openPool[poolIndex] : new OpenTiles(mirrored);
  if (pooled) {
    openPoolActive[poolIndex] = true;
    frontier.reset();
  }
  try {
    visitStamp[start] = stamp;
    cost[start] = 0;
    frontier.push(
      heuristic(start % width, Math.floor(start / width)),
      0,
      start,
    );
    while (frontier.size) {
      const current = frontier.pop();
      if (closedStamp[current] === stamp) continue;
      closedStamp[current] = stamp;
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
        if (!passable(nx, ny) || closedStamp[next] === stamp) continue;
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
          cost[current]! +
          (diagonal ? DIAGONAL : STRAIGHT) * (fromCost + toCost);
        if (visitStamp[next] === stamp && cost[next]! <= step) continue;
        visitStamp[next] = stamp;
        cost[next] = step;
        parents[next] = current;
        const h = heuristic(nx, ny);
        frontier.push(step + h, h, next);
      }
    }
    return [];
  } finally {
    if (pooled) openPoolActive[poolIndex] = false;
  }
}

/**
 * The route a unit actually walks to a point (#288): `findPath`'s tile path
 * with every waypoint dropped that a straight line can skip, so units cross
 * open ground at any angle and turn only around obstacles. See `straighten`.
 *
 * When the destination point lies in the goal tile, the last waypoint is the
 * destination itself, so the final straight line is checked to where the
 * unit really stops. Positions stay integers: waypoints are tile centers or
 * the given destination. `target` is the moving unit (or a domain), as for
 * `findPath`.
 */
export function findRoute(
  state: GameState,
  from: Point,
  destination: Point,
  clearance: number,
  occupied: ReadonlySet<number> = new Set<number>(),
  target: Domain | Pick<Entity, "kind" | "owner"> = "ground",
): Point[] {
  const { domain, mover } = resolveTarget(target);
  const grid = obstacleGrid(state, domain, mover);
  const path = pathToPoint(state, grid, from, destination, occupied, target);
  if (!path.length) return path;
  const { width } = state.map;
  const last = path[path.length - 1]!;
  const goalTile =
    Math.floor(last.y / TILE) * width + Math.floor(last.x / TILE);
  if (
    Math.floor(destination.x / TILE) === Math.floor(last.x / TILE) &&
    Math.floor(destination.y / TILE) === Math.floor(last.y / TILE)
  )
    path[path.length - 1] = { x: destination.x, y: destination.y };
  return straighten(
    state,
    grid,
    domain,
    from,
    path,
    clearance,
    occupied,
    goalTile,
  );
}

/**
 * The route a unit actually walks into an area (#284's movement goals:
 * firing range, unloading, mining): `findPathTo`'s tile path, straightened
 * like `findRoute`. The last waypoint is the nearest tile center the area
 * accepts, so the route still ends inside it.
 */
export function findRouteTo(
  state: GameState,
  from: Point,
  accepts: (point: Point) => boolean,
  clearance: number,
  occupied: ReadonlySet<number> = new Set<number>(),
  target: Domain | Pick<Entity, "kind" | "owner"> = "ground",
): Point[] {
  const { domain, mover } = resolveTarget(target);
  const grid = obstacleGrid(state, domain, mover);
  const path = pathToArea(state, grid, from, accepts, occupied, domain);
  return straighten(state, grid, domain, from, path, clearance, occupied, -1);
}

/**
 * Drops every waypoint of a tile path that a straight line can skip.
 *
 * A straight line is accepted only when a square of half-size `clearance`
 * swept along it touches no blocked tile (terrain, buildings, deposits and,
 * when replanning, `occupied` unit tiles other than `goalTile`), so the
 * unit's body never brushes a corner. For a ground unit, every tile the line
 * touches must also be at the elevation of the tile it starts from, so a
 * shortcut never climbs or drops a level: the tile path's own steps up and
 * down a ramp are kept (#131). The result only ever shortens the tile
 * path: each kept waypoint is one of its points, and the next waypoint is
 * always kept, even when the unit starts off-center and the line to it isn't
 * clear, so a route is never worse than the tile path.
 */
function straighten(
  state: GameState,
  grid: Passable,
  domain: Domain,
  from: Point,
  path: Point[],
  clearance: number,
  occupied: ReadonlySet<number>,
  goalTile: number,
): Point[] {
  if (path.length < 2) return path;
  const { width } = state.map;
  const open: Passable = occupied.size
    ? (x, y) =>
        grid(x, y) &&
        (!occupied.has(y * width + x) || y * width + x === goalTile)
    : grid;
  const route: Point[] = [];
  let anchor = from;
  for (let i = 0; i < path.length;) {
    const level = sameLevel(state, domain, anchor, open);
    // The tile path weighs terrain speed (#686), so a shortcut must not
    // undo its detours round mud or sparse forest:
    // - it takes no longer to walk than the waypoints it skips
    //   (`travelCost`), whatever ground the unit starts on;
    // - its swept body touches no tile slower than the slowest of the tile
    //   path's own waypoints it replaces. The unit's own tile does not count,
    //   so starting on mud never opens a way through other mud.
    // On open ground neither rule applies, so straightening is unaffected.
    let skipped = travelCost(state, domain, anchor, path[i]!);
    let slowest = tileSpeed(state, domain, path[i]!);
    let j = i;
    while (j + 1 < path.length) {
      const next = path[j + 1]!;
      skipped += travelCost(state, domain, path[j]!, next);
      const floor = Math.min(slowest, tileSpeed(state, domain, next));
      const fast: Passable =
        domain === "ground"
          ? (x, y) => level(x, y) && speedAt(state, x, y) >= floor
          : level;
      if (!sweepIsClear(fast, anchor, next, clearance)) break;
      if (travelCost(state, domain, anchor, next) > skipped) break;
      slowest = floor;
      j++;
    }
    route.push(path[j]!);
    anchor = path[j]!;
    i = j + 1;
  }
  return route;
}

/** Terrain speed percent at a tile; ships and flyers count every tile as full speed. */
function tileSpeed(state: GameState, domain: Domain, point: Point): number {
  if (domain !== "ground") return 100;
  return speedAt(state, Math.floor(point.x / TILE), Math.floor(point.y / TILE));
}

function speedAt(state: GameState, x: number, y: number): number {
  return terrainSpeedPercent(state.map.terrain[y * state.map.width + x] ?? 0);
}

/** Samples per tile when weighing a straight line's terrain (`travelCost`). */
const COST_SAMPLES_PER_TILE = 8;

/**
 * How long a straight line from `a` to `b` takes to walk, in the search's
 * terrain-cost units per world unit: its length, each stretch weighted by the
 * tile under it (`terrainCost`, the reciprocal of its speed). Sampled at
 * evenly spaced midpoints, so it is deterministic. Ships ignore terrain.
 */
function travelCost(
  state: GameState,
  domain: Domain,
  a: Point,
  b: Point,
): number {
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  if (domain !== "ground") return length * TRAVEL_SCALE;
  const samples = Math.max(
    1,
    Math.ceil((length * COST_SAMPLES_PER_TILE) / TILE),
  );
  const { width, terrain } = state.map;
  let weight = 0;
  for (let k = 0; k < samples; k++) {
    const t = (k + 0.5) / samples;
    const x = Math.floor((a.x + (b.x - a.x) * t) / TILE),
      y = Math.floor((a.y + (b.y - a.y) * t) / TILE);
    weight += terrainCost(terrain[y * width + x] ?? 0);
  }
  return (length * weight) / samples;
}

/**
 * `open`, limited for a ground unit to tiles at the elevation of the tile
 * `from` stands on (see `straighten`).
 */
function sameLevel(
  state: GameState,
  domain: Domain,
  from: Point,
  open: Passable,
): Passable {
  if (domain !== "ground" || !state.map.elevation) return open;
  const level = tileElevation(
    state,
    Math.floor(from.x / TILE),
    Math.floor(from.y / TILE),
  );
  return (x, y) => open(x, y) && tileElevation(state, x, y) === level;
}

/**
 * Whether `mover`, a body of half-size `clearance`, can move in a straight
 * line from `a` to `b` without touching a tile it cannot stand on
 * (`canStand`), nor, on the ground, changing elevation. For an occasional
 * check (a unit turning a corner); route planning uses the faster grid.
 */
export function lineIsClear(
  state: GameState,
  a: Point,
  b: Point,
  clearance: number,
  mover: Pick<Entity, "kind" | "owner">,
): boolean {
  const domain = domainOf(mover.kind);
  const open: Passable = (x, y) => canStand(state, domain, x, y, mover);
  return sweepIsClear(sameLevel(state, domain, a, open), a, b, clearance);
}

/**
 * Whether a route walked from `from` (straight lines through each waypoint)
 * comes within `clearance` of any of `tiles` (tile indices). Since a
 * straightened route skips tiles, this checks the lines, not just the
 * waypoints.
 */
export function routeCrosses(
  state: GameState,
  from: Point,
  route: readonly Point[],
  tiles: ReadonlySet<number>,
  clearance: number,
): boolean {
  const { width } = state.map;
  const open: Passable = (x, y) => !tiles.has(y * width + x);
  let anchor = from;
  for (const point of route) {
    if (!sweepIsClear(open, anchor, point, clearance)) return true;
    anchor = point;
  }
  return false;
}

/**
 * Whether a square of half-size `r`, moved in a straight line from `a` to
 * `b`, stays clear of every blocked tile. Column by column, it takes the
 * range of y the square covers while any part of it is in that column and
 * checks each tile there. That slightly over-covers (it is a box around the
 * true swept shape), so it may refuse a line that would just fit, but never
 * accepts one that touches a blocked tile. Edges touching exactly count as
 * clear (a box is [x - r, x + r)).
 */
function sweepIsClear(open: Passable, a: Point, b: Point, r: number): boolean {
  const left = Math.min(a.x, b.x),
    right = Math.max(a.x, b.x);
  const firstColumn = Math.floor((left - r) / TILE),
    lastColumn = Math.ceil((right + r) / TILE) - 1;
  for (let column = firstColumn; column <= lastColumn; column++) {
    // The part of the line whose square reaches into this column.
    const from = Math.max(left, column * TILE - r),
      to = Math.min(right, (column + 1) * TILE + r);
    let top: number, bottom: number;
    if (a.x === b.x) {
      top = Math.min(a.y, b.y);
      bottom = Math.max(a.y, b.y);
    } else {
      const yFrom = a.y + ((b.y - a.y) * (from - a.x)) / (b.x - a.x);
      const yTo = a.y + ((b.y - a.y) * (to - a.x)) / (b.x - a.x);
      top = Math.min(yFrom, yTo);
      bottom = Math.max(yFrom, yTo);
    }
    const lastRow = Math.ceil((bottom + r) / TILE) - 1;
    for (let row = Math.floor((top - r) / TILE); row <= lastRow; row++)
      if (!open(column, row)) return false;
  }
  return true;
}
