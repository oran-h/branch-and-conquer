import { TILE, type Entity, type GameState, type Point } from "@bac/shared";
import {
  DEFINITIONS,
  domainOf,
  isHarvester,
  terrainSpeedPercent,
} from "@bac/content";
import { distance } from "../geometry";
import { canStand, findPath, findPathTo } from "../pathfinding";
import { isGroundUnit, isUnit } from "../buildings/occupancy";
import { canTraverseElevation, elevationAdjustedSpeed } from "../topography";
import { isAirborne } from "../targeting";
import { fly } from "./flight";

export const ARRIVAL_DISTANCE = 160;
/** How far from its destination a blocked unit may settle beside idle units. */
export const CROWD_ARRIVAL_DISTANCE = 3 * TILE;

/**
 * Blocked ticks after which a Harvester may slip through its own side's other
 * units (half a second). See `passesThrough` for what counts as blocked.
 */
export const HARVESTER_UNSTICK_TICKS = 10;

/**
 * Whether `mover` may pass through `other`. Only a Harvester passes anything,
 * and only its own side's units:
 * - its own Harvesters, always, so they never queue for one spot at a shared
 *   field (#222);
 * - its own other units (Sentinels, Tanks, Medics, Artillery...) only while
 *   its `blockedTicks` is at HARVESTER_UNSTICK_TICKS or more, so ordinarily
 *   it walks around them like any unit, but it can't be pinned idle between
 *   them (at a rally point, say). The permission ends as soon as it steps
 *   forward clear of every unit it was passing.
 * Buildings, enemy units and every other mover never pass. Callers still
 * check terrain and building tiles separately (`walkable`).
 *
 * `blockedTicks` counts the ticks on which `move` refused the unit's forward
 * step, including ticks on which it then sidestepped or backed off instead.
 * A forward step that succeeds leaves it unchanged, except that a Harvester
 * holding the permission resets it to 0 once that step leaves it overlapping
 * none of its own other units. It also resets to 0 on a new order and
 * whenever the unit replans its path (a new destination tile, an empty path,
 * or 20 blocked ticks).
 */
export function passesThrough(mover: Entity, other: Entity): boolean {
  if (
    !isHarvester(mover.kind) ||
    other.owner !== mover.owner ||
    other.id === mover.id ||
    !isUnit(other)
  )
    return false;
  return (
    isHarvester(other.kind) || mover.blockedTicks >= HARVESTER_UNSTICK_TICKS
  );
}

export function occupiedTiles(state: GameState, entity: Entity): Set<number> {
  const domain = domainOf(entity.kind);
  return new Set(
    state.entities
      .filter(
        (e) =>
          e.id !== entity.id &&
          isGroundUnit(e) &&
          domainOf(e.kind) === domain &&
          !passesThrough(entity, e),
      )
      .map(
        (e) =>
          Math.floor(e.y / TILE) * state.map.width + Math.floor(e.x / TILE),
      ),
  );
}

export type MovementResult = "arrived" | "moving" | "blocked" | "unreachable";

export interface MoveOptions {
  /**
   * Only for a move or attack-move order's own destination: may end the
   * order in a crowd (#183). Callers that follow an entity (an escort
   * following its Harvester) leave it off, because the entity they follow
   * always stands on their destination.
   */
  settleInCrowd?: boolean;
  speedLimit?: number;
}

type MovementGoal =
  | { kind: "point"; destination: Point; settleInCrowd: boolean }
  | {
      kind: "area";
      key: string;
      accepts: (point: Point) => boolean;
      preferredApproach?: Point;
    };

const REPLAN_TICKS = 20;

export function move(
  state: GameState,
  entity: Entity,
  destination: Point,
  options: MoveOptions = {},
): MovementResult {
  return navigate(
    state,
    entity,
    {
      kind: "point",
      destination,
      settleInCrowd: options.settleInCrowd ?? false,
    },
    options.speedLimit,
  );
}

export function moveIntoArea(
  state: GameState,
  entity: Entity,
  key: string,
  accepts: (point: Point) => boolean,
  preferredApproach?: Point,
): MovementResult {
  return navigate(state, entity, {
    kind: "area",
    key,
    accepts,
    preferredApproach,
  });
}

function navigate(
  state: GameState,
  entity: Entity,
  goal: MovementGoal,
  speedLimit?: number,
): MovementResult {
  const accepts =
    goal.kind === "area"
      ? goal.accepts
      : (point: Point) => distance(point, goal.destination) < ARRIVAL_DISTANCE;
  // A flyer keeps no path: it goes straight to the goal over anything, to the
  // exact point or, for an area goal, toward its approach point until it is
  // inside the area.
  if (isAirborne(entity)) {
    const destination =
      goal.kind === "point" ? goal.destination : goal.preferredApproach;
    if (accepts(entity) || (destination && fly(state, entity, destination))) {
      entity.path = [];
      entity.pathGoal = "";
      return "arrived";
    }
    return destination ? "moving" : "unreachable";
  }
  if (accepts(entity)) {
    entity.path = [];
    entity.pathGoal = "";
    return "arrived";
  }
  const domain = domainOf(entity.kind);
  const key =
    goal.kind === "area"
      ? goal.key
      : `${Math.floor(goal.destination.x / TILE)},${Math.floor(goal.destination.y / TILE)}`;
  const last = entity.path.at(-1);
  // Keep pursuing moving goals, but stagger retries for disconnected areas.
  if (
    goal.kind === "area" &&
    !last &&
    entity.pathGoal === key &&
    (state.tick + entity.id) % REPLAN_TICKS !== 0
  )
    return "unreachable";

  if (
    entity.pathGoal !== key ||
    !last ||
    (goal.kind === "area" && !accepts(last)) ||
    entity.blockedTicks >= REPLAN_TICKS
  ) {
    const crowded = entity.blockedTicks >= REPLAN_TICKS;
    const point =
      goal.kind === "point" ? goal.destination : goal.preferredApproach;
    const occupied =
      crowded || (goal.kind === "area" && !point)
        ? occupiedTiles(state, entity)
        : undefined;
    let path = point ? findPath(state, entity, point, occupied, entity) : [];
    if (point && occupied && !path.length)
      path = findPath(state, entity, point, undefined, entity);
    if (goal.kind === "area") {
      const end = path.at(-1);
      if (!end || !goal.accepts(end)) {
        const traffic = occupied ?? occupiedTiles(state, entity);
        path = findPathTo(state, entity, goal.accepts, traffic, entity);
        if (!path.length)
          path = findPathTo(state, entity, goal.accepts, undefined, entity);
      }
    }
    entity.path = path;
    entity.pathGoal = key;
    entity.blockedTicks = 0;
  }
  let target = entity.path[0];
  if (!target) return "unreachable";
  const curTileX = Math.floor(entity.x / TILE);
  const curTileY = Math.floor(entity.y / TILE);
  if (
    goal.kind === "point" &&
    entity.path.length === 1 &&
    canStand(
      state,
      domain,
      Math.floor(goal.destination.x / TILE),
      Math.floor(goal.destination.y / TILE),
      entity,
    ) &&
    (domain === "water" ||
      canTraverseElevation(
        state,
        curTileX,
        curTileY,
        Math.floor(goal.destination.x / TILE),
        Math.floor(goal.destination.y / TILE),
      ))
  )
    target = goal.destination;
  const result = stepAlongWaypoint(
    state,
    entity,
    target,
    undefined,
    goal,
    speedLimit,
  );
  if (result === "arrived") return result;
  if (accepts(entity)) {
    entity.path = [];
    entity.pathGoal = "";
    return "arrived";
  }
  // An area route must enter the actual action range at its final waypoint.
  if (
    (goal.kind === "point" || entity.path.length > 1) &&
    distance(entity, target) < ARRIVAL_DISTANCE
  )
    entity.path.shift();
  return result;
}

/** Follow the Dog's chosen route without sidestepping onto a different tile. */
export function advanceWaypoint(
  state: GameState,
  entity: Entity,
  target: Point,
  canEnterTile: (x: number, y: number) => boolean,
): boolean {
  if (distance(entity, target) < ARRIVAL_DISTANCE) return true;
  stepAlongWaypoint(state, entity, target, canEnterTile);
  return distance(entity, target) < ARRIVAL_DISTANCE;
}

function stepAlongWaypoint(
  state: GameState,
  entity: Entity,
  target: Point,
  canEnterTile?: (x: number, y: number) => boolean,
  goal?: MovementGoal,
  speedLimit = DEFINITIONS[entity.kind].speed,
): MovementResult {
  const domain = domainOf(entity.kind);
  const curTileX = Math.floor(entity.x / TILE);
  const curTileY = Math.floor(entity.y / TILE);
  const length = distance(entity, target);
  const tileX = Math.floor(entity.x / TILE);
  const tileY = Math.floor(entity.y / TILE);
  const tile = state.map.terrain[tileY * state.map.width + tileX] ?? 0;
  const terrainSpeed =
    domain === "ground"
      ? Math.max(1, Math.round((speedLimit * terrainSpeedPercent(tile)) / 100))
      : speedLimit;
  const stepSpeed =
    domain === "water"
      ? terrainSpeed
      : elevationAdjustedSpeed(state, entity, target, terrainSpeed);
  const speed = Math.min(stepSpeed, length);
  const dx = Math.round(((target.x - entity.x) / Math.max(length, 1)) * speed);
  const dy = Math.round(((target.y - entity.y) / Math.max(length, 1)) * speed);
  // Airborne units fly over, and ground units and ships (on the water or
  // under a bridge) do not touch each other: only units of one domain collide.
  const overlaps = (x: number, y: number, e: Entity): boolean =>
    e.id !== entity.id &&
    isGroundUnit(e) &&
    domainOf(e.kind) === domain &&
    Math.hypot(e.x - x, e.y - y) <
      DEFINITIONS[e.kind].radius + DEFINITIONS[entity.kind].radius;
  // Terrain, water and elevation (#131) for a step to (x, y), ignoring units.
  const standable = (x: number, y: number): boolean => {
    const nextTileX = Math.floor(x / TILE);
    const nextTileY = Math.floor(y / TILE);
    if (
      !canStand(state, domain, nextTileX, nextTileY, entity) ||
      (canEnterTile && !canEnterTile(nextTileX, nextTileY))
    )
      return false;
    return (
      domain !== "ground" ||
      canTraverseElevation(state, curTileX, curTileY, nextTileX, nextTileY)
    );
  };
  // The one rule for whether unit `e` keeps this unit from standing at
  // (x, y): same domain and overlapping, not one it may pass through (#226),
  // and not one it is already stepping away from. Crowd settling uses it too.
  const blocks = (x: number, y: number, e: Entity): boolean =>
    overlaps(x, y, e) && !passesThrough(entity, e) && !movesApart(x, y, e);
  const canOccupy = (x: number, y: number): boolean =>
    standable(x, y) && !state.entities.some((e) => blocks(x, y, e));
  // A unit already overlapping another (a Harvester that stopped while
  // passing its own Sentinel, say) may always step away from it, never
  // deeper; otherwise neither could ever move again.
  const movesApart = (x: number, y: number, e: Entity): boolean =>
    overlaps(entity.x, entity.y, e) &&
    Math.hypot(e.x - x, e.y - y) > Math.hypot(e.x - entity.x, e.y - entity.y);
  let chosen: Point | null = null;
  const direct = canOccupy(entity.x + dx, entity.y + dy);
  if (direct) {
    chosen = { x: entity.x + dx, y: entity.y + dy };
    // Clear of the units it slipped through: walk around them again.
    if (
      isHarvester(entity.kind) &&
      entity.blockedTicks >= HARVESTER_UNSTICK_TICKS &&
      !state.entities.some(
        (e) => !isHarvester(e.kind) && overlaps(chosen!.x, chosen!.y, e),
      )
    )
      entity.blockedTicks = 0;
  } else {
    if (canEnterTile) {
      entity.blockedTicks++;
      return "blocked";
    }
    // Deterministic sidesteps and backoff let head-on traffic yield without
    // physics timing. The side tried first alternates with the unit's place
    // among its own side's entities (in id order), so neighbours in a crowd
    // step different ways and the crowd settles (#183). A unit and its
    // half-turn twin hold the same place on their sides, while their ids
    // can differ in parity, so they step the mirrored way (a half turn
    // keeps left as left; #343).
    let ordinal = 0;
    for (const other of state.entities)
      if (other.owner === entity.owner && other.id < entity.id) ordinal++;
    const sign = ordinal % 2 === 0 ? 1 : -1;
    const offsets = [
      [-dy * sign, dx * sign],
      [dy * sign, -dx * sign],
      [-dx, -dy],
    ];
    for (const [ox, oy] of offsets) {
      if (canOccupy(entity.x + ox!, entity.y + oy!)) {
        chosen = { x: entity.x + ox!, y: entity.y + oy! };
        break;
      }
    }
    entity.blockedTicks++;
    // #183: another unit already stands on the destination and an idle unit
    // blocks the way, so settle here instead of stepping back and forth
    // forever. Both checks use `blocks`, the same rule as the step itself,
    // so a unit this one may pass through (#226) never counts. An idle enemy
    // counts as a blocker on purpose: the unit settles and, now idle, fires
    // at it. Moving blockers and a free destination still get the sidesteps
    // and the re-plan around units, so traffic keeps flowing and free spots
    // are used.
    const step = { x: entity.x + dx, y: entity.y + dy };
    if (
      goal?.kind === "point" &&
      goal.settleInCrowd &&
      entity.blockedTicks >= REPLAN_TICKS &&
      distance(entity, goal.destination) <= CROWD_ARRIVAL_DISTANCE &&
      state.entities.some((e) =>
        blocks(goal.destination.x, goal.destination.y, e),
      ) &&
      standable(step.x, step.y) &&
      state.entities.some(
        (e) => e.order.type === "idle" && blocks(step.x, step.y, e),
      )
    ) {
      entity.path = [];
      entity.pathGoal = "";
      return "arrived";
    }
  }
  if (chosen) {
    entity.facing = Math.atan2(chosen.y - entity.y, chosen.x - entity.x);
    entity.x = chosen.x;
    entity.y = chosen.y;
  }
  return direct ? "moving" : "blocked";
}
