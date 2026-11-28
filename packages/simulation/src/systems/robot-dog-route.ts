import { DEFINITIONS, ROBOT_DOG_DISARM_TICKS, tileCenter } from "@bac/content";
import {
  TILE,
  type CrystalMine,
  type Entity,
  type GameState,
  type Order,
  type Point,
} from "@bac/shared";
import { isUnit } from "../buildings/occupancy";
import { canObserve, canObserveEnemyMineTile } from "../observation";
import { walkable } from "../pathfinding";
import { canTraverseElevation } from "../topography";
import { occupiedTiles } from "./movement";

const directions = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
] as const;
type Candidate = { tile: number; cost: number };

/** Keep a small frontier in descending cost order so the cheapest pops first. */
function enqueue(frontier: Candidate[], entry: Candidate): void {
  let low = 0;
  let high = frontier.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (frontier[mid]!.cost >= entry.cost) low = mid + 1;
    else high = mid;
  }
  frontier.splice(low, 0, entry);
}

/** Preserve known obstacles while their tiles are out of sight, for this order only. */
export function updateKnownMineTiles(
  state: GameState,
  dog: Entity,
  order: Extract<Order, { type: "disarm-mine" }>,
): ReadonlySet<number> {
  const index = (tileX: number, tileY: number) =>
    tileY * state.map.width + tileX;
  const known = new Map<number, Pick<CrystalMine, "tileX" | "tileY">>();
  for (const tile of order.knownMineTiles ?? []) {
    if (!canObserveEnemyMineTile(state, dog.owner, tile))
      known.set(index(tile.tileX, tile.tileY), tile);
  }
  const target = index(order.mineTile.tileX, order.mineTile.tileY);
  for (const mine of state.mines) {
    if (mine.owner === dog.owner) continue;
    const tile = index(mine.tileX, mine.tileY);
    if (tile !== target && canObserveEnemyMineTile(state, dog.owner, mine))
      known.set(tile, { tileX: mine.tileX, tileY: mine.tileY });
  }
  if (known.size) order.knownMineTiles = [...known.values()];
  else delete order.knownMineTiles;
  return new Set(known.keys());
}

/**
 * Prefer zero exposure, then the lowest estimated exposure, then distance.
 * Include the stationary disarm in the score so the dog approaches from the
 * safer side even when it can reach a closer side sooner.
 */
export function nextDisarmWaypoint(
  state: GameState,
  dog: Entity,
  mine: Pick<CrystalMine, "tileX" | "tileY">,
  blockedMines: ReadonlySet<number>,
): Point | null {
  const { width, height } = state.map;
  const start = Math.floor(dog.y / TILE) * width + Math.floor(dog.x / TILE);
  const size = width * height;
  const cost = new Float64Array(size).fill(Infinity);
  const danger = new Int32Array(size).fill(-1);
  const firstStep = new Int32Array(size);
  const occupied = occupiedTiles(state, dog);
  const dogRadius = DEFINITIONS[dog.kind].radius;
  const threats = state.entities
    .filter(
      (e) =>
        e.owner !== dog.owner &&
        e.health > 0 &&
        e.construction === 0 &&
        canObserve(state, dog.owner, e),
    )
    .map((e) => {
      const weapon = DEFINITIONS[e.kind].weapon;
      return {
        x: e.x,
        y: e.y,
        radius:
          weapon && weapon.damage > 0
            ? weapon.range + dogRadius
            : isUnit(e)
              ? 2 * TILE
              : 0,
      };
    })
    .filter((e) => e.radius > 0);
  const exposure = (tile: number) => {
    const cached = danger[tile]!;
    if (cached >= 0) return cached;
    const p = tileCenter(tile % width, Math.floor(tile / width));
    let total = 0;
    for (const threat of threats) {
      const distance = Math.hypot(p.x - threat.x, p.y - threat.y);
      if (distance <= threat.radius)
        total += 1 + Math.floor((threat.radius - distance) / TILE);
    }
    danger[tile] = total;
    return total;
  };

  const exposureWeight = size + 1;
  const tileTravelTicks = Math.ceil(
    TILE / DEFINITIONS[dog.kind].movement!.speed,
  );
  const frontier: Candidate[] = [{ tile: start, cost: 0 }];
  cost[start] = 0;
  firstStep[start] = start;
  let bestCost = Infinity;
  let bestStep: number | undefined;
  while (frontier.length) {
    const current = frontier.pop()!;
    if (current.cost >= bestCost) break;
    if (cost[current.tile] !== current.cost) continue;
    const x = current.tile % width;
    const y = Math.floor(current.tile / width);
    if (
      Math.abs(x - mine.tileX) + Math.abs(y - mine.tileY) === 1 &&
      !blockedMines.has(current.tile) &&
      walkable(state, x, y)
    ) {
      const total =
        current.cost +
        exposure(current.tile) * ROBOT_DOG_DISARM_TICKS * exposureWeight;
      if (total < bestCost) {
        bestCost = total;
        bestStep = firstStep[current.tile];
      }
    }
    for (const [dx, dy] of directions) {
      const nx = x + dx;
      const ny = y + dy;
      const next = ny * width + nx;
      if (
        !walkable(state, nx, ny) ||
        !canTraverseElevation(state, x, y, nx, ny) ||
        occupied.has(next) ||
        (nx === mine.tileX && ny === mine.tileY) ||
        blockedMines.has(next)
      )
        continue;
      const score =
        current.cost + 1 + exposure(next) * tileTravelTicks * exposureWeight;
      if (score >= cost[next]!) continue;
      cost[next] = score;
      firstStep[next] =
        current.tile === start ? next : firstStep[current.tile]!;
      enqueue(frontier, { tile: next, cost: score });
    }
  }
  return bestStep === undefined
    ? null
    : tileCenter(bestStep % width, Math.floor(bestStep / width));
}
