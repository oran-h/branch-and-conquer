import { TILE, type Entity, type GameState, type Point } from "@bac/shared";
import {
  DEFINITIONS,
  rallyCategoryOf,
  SCATTER_DISTANCE,
  tileCenter,
} from "@bac/content";
import { isGroundUnit, tileOf } from "../buildings/occupancy";
import { setOrder } from "../orders";
import { findPath, mirroredFor, walkable } from "../pathfinding";
import { isEntrenched } from "./trenches";

/**
 * Scatter (#756): a manual command that spreads the selected infantry apart,
 * each unit on its own plain move order away from the group's center, with
 * no destination click. Counterplay to splash damage and Tank crushing.
 *
 * Only infantry in the rally sense scatters (`rallyCategoryOf`:
 * Sentinels, Medics, the Attack Dog, ...). Entrenched infantry stays: the
 * command must not pull it out of its protection. Units in transports,
 * garrisons, tunnels or the cable car are not orderable surface entities,
 * so the ordinary command rules already exclude them.
 */

/** Whether `entity` is infantry a Scatter order may move right now. */
export function canScatter(
  state: Readonly<GameState>,
  entity: Entity,
): boolean {
  return (
    entity.health > 0 &&
    !entity.tunnel &&
    entity.movement !== undefined &&
    rallyCategoryOf(entity.kind) === "infantry" &&
    !isEntrenched(state, entity)
  );
}

/**
 * Directions for a unit with no direction of its own (alone, or standing
 * exactly on the group's center), fixed by entity id so the outcome never
 * depends on selection order (#756).
 */
const TIE_BREAK: readonly (readonly [number, number])[] = [
  [1, 0],
  [Math.SQRT1_2, Math.SQRT1_2],
  [0, 1],
  [-Math.SQRT1_2, Math.SQRT1_2],
  [-1, 0],
  [-Math.SQRT1_2, -Math.SQRT1_2],
  [0, -1],
  [Math.SQRT1_2, -Math.SQRT1_2],
];

/** A body a destination must keep clear of: a position and its radius. */
interface Body extends Point {
  radius: number;
}

const bodyOf = (entity: Entity): Body => ({
  x: entity.x,
  y: entity.y,
  radius: DEFINITIONS[entity.kind].radius,
});

/** Whether `point` keeps `radius` clear of every body in `bodies`. */
function clearOfBodies(
  point: Point,
  radius: number,
  bodies: readonly Body[],
): boolean {
  return bodies.every(
    (body) =>
      Math.hypot(point.x - body.x, point.y - body.y) >= radius + body.radius,
  );
}

/**
 * The free standable tile nearest `ideal` that `unit` may scatter to:
 * within SCATTER_DISTANCE of the unit's own position, not its current
 * tile, body-clear of everything that stays put (`standing`) and of the
 * destinations other scattering units were already given (`assigned`),
 * and reachable by the unit's ordinary movement rules (`findPath`, so
 * elevation and clearance count, #756). Candidates are ordered by
 * distance to `ideal`, ties in row-major order, reversed for the mirrored
 * player (#343). Returns nothing when no candidate passes.
 */
function scatterTile(
  state: GameState,
  unit: Entity,
  ideal: Point,
  standing: readonly Body[],
  assigned: readonly Body[],
): { tileX: number; tileY: number } | undefined {
  const { width, height } = state.map;
  const home = tileOf(unit);
  const radius = DEFINITIONS[unit.kind].radius;
  const reach = Math.ceil(SCATTER_DISTANCE / TILE);
  const candidates: { tileX: number; tileY: number; toIdeal: number }[] = [];
  for (let tileY = home.tileY - reach; tileY <= home.tileY + reach; tileY++)
    for (let tileX = home.tileX - reach; tileX <= home.tileX + reach; tileX++) {
      if (tileX < 0 || tileY < 0 || tileX >= width || tileY >= height) continue;
      if (tileX === home.tileX && tileY === home.tileY) continue;
      const center = tileCenter(tileX, tileY);
      // The bound is the unit's own displacement, not a group measure.
      if (Math.hypot(center.x - unit.x, center.y - unit.y) > SCATTER_DISTANCE)
        continue;
      if (!walkable(state, tileX, tileY, unit)) continue;
      if (!clearOfBodies(center, radius, standing)) continue;
      if (!clearOfBodies(center, radius, assigned)) continue;
      candidates.push({
        tileX,
        tileY,
        toIdeal: Math.hypot(center.x - ideal.x, center.y - ideal.y),
      });
    }
  const flip = mirroredFor(unit) ? -1 : 1;
  candidates.sort(
    (a, b) =>
      a.toIdeal - b.toIdeal ||
      flip * (a.tileY - b.tileY) ||
      flip * (a.tileX - b.tileX),
  );
  // Standable is not reachable: a rock ring keeps ordinary movement out of
  // an open tile beyond it. Take the best candidate a legal route reaches
  // without a detour: a panic move must stay a short walk, so a route may
  // use at most twice the scatter distance, not circle a wall to end two
  // tiles away.
  return candidates.find(({ tileX, tileY }) => {
    const path = findPath(
      state,
      unit,
      tileCenter(tileX, tileY),
      new Set(),
      unit,
    );
    if (!path.length) return false;
    let walked = 0;
    let from: Point = unit;
    for (const waypoint of path) {
      walked += Math.hypot(waypoint.x - from.x, waypoint.y - from.y);
      from = waypoint;
    }
    return walked <= 2 * SCATTER_DISTANCE;
  });
}

/**
 * Gives each eligible unit among `selected` its own move order away from
 * the eligible units' center: at most SCATTER_DISTANCE from where it
 * stands, on a standable, reachable tile kept body-clear of every unit
 * that stays put and of the other scattering units' destinations. A unit
 * with no such tile keeps its current order, waypoints and attacker
 * memory, and its body keeps blocking its spot for the movers after it.
 * Units are processed by ascending id, so the outcome is deterministic
 * for both players and across snapshots.
 */
export function applyScatter(state: GameState, selected: Entity[]): void {
  const movers = selected
    .filter((unit) => canScatter(state, unit))
    .sort((a, b) => a.id - b.id);
  if (!movers.length) return;
  const center = {
    x: movers.reduce((sum, unit) => sum + unit.x, 0) / movers.length,
    y: movers.reduce((sum, unit) => sum + unit.y, 0) / movers.length,
  };
  // Bodies that stay put: every other ground unit now, plus any mover that
  // turns out unable to leave. Re-run until fixed point so earlier committed
  // destinations also keep clear of later fallbacks (#756).
  const moverIds = new Set(movers.map((unit) => unit.id));
  const baseStanding: Body[] = state.entities
    .filter(
      (other) =>
        isGroundUnit(other) && other.health > 0 && !moverIds.has(other.id),
    )
    .map(bodyOf);
  const stuckIds = new Set<number>();
  let plan = new Map<number, Point>();
  while (true) {
    const standing: Body[] = [
      ...baseStanding,
      ...movers.filter((unit) => stuckIds.has(unit.id)).map(bodyOf),
    ];
    const assigned: Body[] = [];
    plan = new Map<number, Point>();
    let addedStuck = false;
    for (const unit of movers) {
      if (stuckIds.has(unit.id)) continue;
      const away = { x: unit.x - center.x, y: unit.y - center.y };
      const length = Math.hypot(away.x, away.y);
      const [dx, dy] = length
        ? [away.x / length, away.y / length]
        : TIE_BREAK[unit.id % TIE_BREAK.length]!;
      const ideal = {
        x: unit.x + dx * SCATTER_DISTANCE,
        y: unit.y + dy * SCATTER_DISTANCE,
      };
      const tile = scatterTile(state, unit, ideal, standing, assigned);
      if (!tile) {
        // No legal destination: the unit keeps its current order untouched
        // (#756), and its body keeps occupying its spot.
        stuckIds.add(unit.id);
        standing.push(bodyOf(unit));
        addedStuck = true;
        continue;
      }
      const destination = tileCenter(tile.tileX, tile.tileY);
      assigned.push({ ...destination, radius: DEFINITIONS[unit.kind].radius });
      plan.set(unit.id, destination);
    }
    if (!addedStuck) break;
  }
  for (const unit of movers) {
    const destination = plan.get(unit.id);
    if (!destination) continue;
    // A new order is the player's decision, like move or stop (#273).
    unit.lastAttackerId = null;
    unit.lastAttackedTick = -1;
    setOrder(unit, { type: "move", destination });
  }
}
