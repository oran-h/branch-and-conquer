import { isFrozen, isPinned } from "./pin";
import { TILE, type Entity, type GameState, type Point } from "@bac/shared";
import {
  CRIPPLED_SPEED_PERCENT,
  DEFINITIONS,
  RAIN_SPEED_PERCENT,
  domainOf,
  isCrippled,
  isHarvester,
  raining,
  terrainSpeedPercent,
  tileCenter,
} from "@bac/content";
import { distance } from "../geometry";
import { observe } from "../observation";
import {
  canStand,
  findRoute,
  findRouteTo,
  lineIsClear,
  mirroredFor,
} from "../pathfinding";
import { isGroundUnit, isUnit } from "../buildings/occupancy";
import { canTraverseElevation, elevationAdjustedSpeed } from "../topography";
import { isAirborne } from "../targeting";
import {
  entityOrdinal,
  relocateEntity,
  someNearbyUnit,
  spatialIndexFor,
} from "../spatial-index";
import { fly } from "./flight";
import { canCrush } from "./crushing";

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
 * holding the permission resets it to 0 once that step takes it from
 * overlapping one of its own other units to overlapping none. It also resets to 0 on a new order and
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
    isHarvester(other.kind) ||
    (mover.movement?.blockedTicks ?? 0) >= HARVESTER_UNSTICK_TICKS
  );
}

/**
 * How far a straightened route keeps from blocked tiles (#288): the unit's
 * radius, so its body never brushes a rock, building or deposit corner.
 * Capped just under half a tile so any unit can still walk straight down a
 * one-tile corridor.
 */
export function routeClearance(entity: Entity): number {
  return Math.min(DEFINITIONS[entity.kind].radius, TILE / 2 - 1);
}

export function occupiedTiles(state: GameState, entity: Entity): Set<number> {
  const domain = domainOf(entity.kind);
  const candidates = spatialIndexFor(state)?.groundUnits ?? state.entities;
  return new Set(
    candidates
      .filter(
        (e) =>
          e.id !== entity.id &&
          isGroundUnit(e) &&
          domainOf(e.kind) === domain &&
          !passesThrough(entity, e) &&
          !canCrush(state, entity, e),
      )
      .map(
        (e) =>
          Math.floor(e.y / TILE) * state.map.width + Math.floor(e.x / TILE),
      ),
  );
}

/** The eight neighbouring tiles in row-major order. */
const NEIGHBOURS = [
  [-1, -1],
  [0, -1],
  [1, -1],
  [-1, 0],
  [1, 0],
  [-1, 1],
  [0, 1],
  [1, 1],
] as const;

/**
 * When `entity` stands on a tile another unit occupies, the centre of the
 * free neighbouring tile nearest its position, to plan a replan around units
 * from (#409); otherwise, or when no neighbour is free, null. A neighbour is
 * free when the unit could stand on it and step to it without climbing a
 * cliff, no unit occupies it, and, for a diagonal one, neither tile beside
 * the step is occupied or closed (the path search's corner rule). Equally
 * near tiles are decided in row-major order, or in the reverse order for the
 * second player, so its half-turn mirrored unit picks the mirrored tile.
 */
function crowdExit(
  state: GameState,
  entity: Entity,
  occupied: ReadonlySet<number>,
): Point | null {
  const { width } = state.map;
  const x = Math.floor(entity.x / TILE);
  const y = Math.floor(entity.y / TILE);
  if (!occupied.has(y * width + x)) return null;
  const domain = domainOf(entity.kind);
  const open = (tx: number, ty: number): boolean =>
    canStand(state, domain, tx, ty, entity) &&
    !occupied.has(ty * width + tx) &&
    (domain !== "ground" || canTraverseElevation(state, x, y, tx, ty));
  const order = mirroredFor(entity) ? [...NEIGHBOURS].reverse() : NEIGHBOURS;
  let best: Point | null = null;
  let bestDistance = Infinity;
  for (const [dx, dy] of order) {
    if (!open(x + dx, y + dy)) continue;
    if (dx !== 0 && dy !== 0 && (!open(x + dx, y) || !open(x, y + dy)))
      continue;
    const center = tileCenter(x + dx, y + dy);
    const d = distance(entity, center);
    if (d < bestDistance) {
      best = center;
      bestDistance = d;
    }
  }
  return best;
}

/**
 * Whether `entity`'s next step toward `target`, at its base speed, would
 * run into a unit, by the same rule `navigate` applies to the step itself:
 * a unit of its domain whose body it would overlap, that it may not pass
 * through, and that it is not already stepping away from.
 */
function stepBlocked(state: GameState, entity: Entity, target: Point): boolean {
  const length = distance(entity, target);
  if (length === 0) return false;
  const speed = Math.min(DEFINITIONS[entity.kind].movement?.speed ?? 0, length);
  const x = entity.x + Math.round(((target.x - entity.x) / length) * speed);
  const y = entity.y + Math.round(((target.y - entity.y) / length) * speed);
  const domain = domainOf(entity.kind);
  const radius = DEFINITIONS[entity.kind].radius;
  const blockedBy = (e: Entity): boolean => {
    if (
      e.id === entity.id ||
      !isGroundUnit(e) ||
      domainOf(e.kind) !== domain ||
      passesThrough(entity, e) ||
      canCrush(state, entity, e)
    )
      return false;
    const reach = DEFINITIONS[e.kind].radius + radius;
    const after = Math.hypot(e.x - x, e.y - y);
    const now = Math.hypot(e.x - entity.x, e.y - entity.y);
    return after < reach && !(now < reach && after > now);
  };
  const index = spatialIndexFor(state);
  return index
    ? someNearbyUnit(index, x, y, radius, blockedBy)
    : state.entities.some(blockedBy);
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
  /** Reach the exact point through normal movement instead of its arrival radius. */
  exact?: boolean;
  /** Plan using the mover's observation, while still colliding with the world. */
  observedPath?: boolean;
  speedLimit?: number;
  /**
   * The id of an enemy the unit could not reach and is walking past (#467).
   * It is kept in the path goal, so combat can skip that enemy until the
   * next replan tick instead of searching for a way to it every tick.
   */
  passing?: number;
}

type MovementGoal =
  | {
      kind: "point";
      destination: Point;
      settleInCrowd: boolean;
      exact?: boolean;
      observedPath?: boolean;
      passing?: number;
    }
  | {
      kind: "area";
      key: string;
      accepts: (point: Point) => boolean;
      preferredApproach?: Point;
    };

const REPLAN_TICKS = 20;
/**
 * Re-plans near its destination without getting closer after which a unit
 * blocked by an idle unit settles even though its destination is free: idle
 * units have walled that destination in (#228).
 */
const WALLED_IN_REPLANS = 3;
/**
 * How far from its destination a stalled unit may settle (#228). A large
 * crowd spreads past CROWD_ARRIVAL_DISTANCE, and its outer units are held by
 * units that are themselves stuck, so stalling allows a wider reach than an
 * occupied destination does.
 */
const STALL_REACH = 6 * TILE;

const passingTag = (targetId: number) => `|past:${targetId}`;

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
      settleInCrowd: !options.exact && (options.settleInCrowd ?? false),
      exact: options.exact,
      observedPath: options.observedPath,
      passing: options.passing,
    },
    options.speedLimit,
  );
}

/**
 * Whether the unit is walking past `targetId` as unreachable (a `move` with
 * `passing`) and this is not its replan tick, so it should not try to reach
 * that target again yet.
 */
export function walkingPast(
  state: Readonly<GameState>,
  entity: Entity,
  targetId: number,
): boolean {
  return (
    entity.movement?.pathGoal.endsWith(passingTag(targetId)) === true &&
    (state.tick + entity.id) % REPLAN_TICKS !== 0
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
  const movement = DEFINITIONS[entity.kind].movement;
  const route = entity.movement;
  if (!movement || !route) return "unreachable";
  const accepts =
    goal.kind === "area"
      ? goal.accepts
      : (point: Point) =>
          goal.exact
            ? point.x === goal.destination.x && point.y === goal.destination.y
            : distance(point, goal.destination) < ARRIVAL_DISTANCE;
  // A flyer keeps no path: it goes straight to the goal over anything, to the
  // exact point or, for an area goal, toward its approach point until it is
  // inside the area.
  if (isAirborne(entity)) {
    const destination =
      goal.kind === "point" ? goal.destination : goal.preferredApproach;
    if (
      accepts(entity) ||
      (destination &&
        fly(state, entity, destination, goal.kind === "point" && goal.exact))
    ) {
      route.path = [];
      route.pathGoal = "";
      return "arrived";
    }
    return destination ? "moving" : "unreachable";
  }
  if (accepts(entity)) {
    route.path = [];
    route.pathGoal = "";
    return "arrived";
  }
  // A pinned unit (#423) holds its ground but keeps its order and its path.
  if (isFrozen(state, entity) || isPinned(state, entity)) return "moving";
  const domain = domainOf(entity.kind);
  if (
    goal.kind === "point" &&
    goal.exact &&
    !canStand(
      state,
      domain,
      Math.floor(goal.destination.x / TILE),
      Math.floor(goal.destination.y / TILE),
      entity,
    )
  )
    return "unreachable";
  const pontoonTag = state.pontoonVersion ? `@p${state.pontoonVersion}` : "";
  const key =
    (goal.kind === "area"
      ? goal.key
      : `${Math.floor(goal.destination.x / TILE)},${Math.floor(goal.destination.y / TILE)}` +
        (goal.exact ? "|exact" : "") +
        (goal.passing === undefined ? "" : passingTag(goal.passing))) +
    pontoonTag;
  const last = route.path.at(-1);
  // Keep pursuing moving goals, but stagger retries for disconnected areas.
  // Return "moving", not "unreachable": combat cancels an Attack on
  // unreachable (#473 / #467), and this soft wait is only "try again on the
  // replan tick", not a proven no-route (#905).
  if (
    goal.kind === "area" &&
    !last &&
    route.pathGoal === key &&
    (state.tick + entity.id) % REPLAN_TICKS !== 0
  )
    return "moving";

  if (
    route.pathGoal !== key ||
    !last ||
    (goal.kind === "area" && !accepts(last)) ||
    route.blockedTicks >= REPLAN_TICKS
  ) {
    const crowded = route.blockedTicks >= REPLAN_TICKS;
    const clearance = routeClearance(entity);
    const planningState =
      goal.kind === "point" && goal.observedPath
        ? observe(state, entity.owner)
        : state;
    const remaining =
      goal.kind === "point" ? distance(entity, goal.destination) : Infinity;
    if (
      crowded &&
      goal.kind === "point" &&
      goal.settleInCrowd &&
      remaining <= STALL_REACH
    ) {
      // A re-plan counts as stalled unless the unit got at least its own
      // radius closer since the last counted one: units sliding along a
      // building edge or around a row keep making progress (#228).
      const stall = entity.crowdStall;
      entity.crowdStall =
        stall && remaining > stall.closest - DEFINITIONS[entity.kind].radius
          ? { replans: stall.replans + 1, closest: stall.closest }
          : { replans: 0, closest: Math.round(remaining) };
    }
    const point =
      goal.kind === "point" ? goal.destination : goal.preferredApproach;
    const occupied =
      crowded || (goal.kind === "area" && !point)
        ? occupiedTiles(planningState, entity)
        : undefined;
    // Straightened routes (#288) for both kinds of goal, from `from`: the
    // unit itself, or the free tile beside a row it steps out of (#409).
    const plan = (from: Point): Point[] => {
      let path = point
        ? findRoute(planningState, from, point, clearance, occupied, entity)
        : [];
      if (point && occupied && !path.length)
        path = findRoute(
          planningState,
          from,
          point,
          clearance,
          undefined,
          entity,
        );
      if (goal.kind === "area") {
        const end = path.at(-1);
        if (!end || !goal.accepts(end)) {
          const traffic = occupied ?? occupiedTiles(state, entity);
          path = findRouteTo(
            state,
            from,
            goal.accepts,
            clearance,
            traffic,
            entity,
          );
          if (!path.length)
            path = findRouteTo(
              state,
              from,
              goal.accepts,
              clearance,
              undefined,
              entity,
            );
        }
      }
      return path;
    };
    let path = plan(entity);
    // A unit pushed back into a row of units stands on a tile the row also
    // occupies. Searching from that tile, the cheapest way around units can
    // be one step straight through the row, where the bodies that blocked it
    // still stand, so every replan would send it back into them (#409). Only
    // then, when the new path's first step is blocked at once, plan from the
    // free tile beside it instead and step onto that tile first.
    const exit =
      crowded &&
      occupied &&
      path[0] &&
      stepBlocked(planningState, entity, path[0])
        ? crowdExit(planningState, entity, occupied)
        : null;
    if (exit) {
      // The owner keeps the search's mirrored tie-breaking for Red (#343).
      const start = { ...exit, owner: entity.owner };
      const around = plan(start);
      if (around.length) {
        // The search leaves its own start tile out of the path (or returns
        // that tile alone, when it already reaches the goal).
        if (around[0]!.x !== exit.x || around[0]!.y !== exit.y)
          around.unshift(exit);
        path = around;
      }
    }
    route.path = path;
    route.pathGoal = key;
    route.blockedTicks = 0;
  }
  let target = route.path[0];
  if (!target) return "unreachable";
  const curTileX = Math.floor(entity.x / TILE);
  const curTileY = Math.floor(entity.y / TILE);
  if (
    goal.kind === "point" &&
    route.path.length === 1 &&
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
  const length = distance(entity, target);
  const tileX = Math.floor(entity.x / TILE);
  const tileY = Math.floor(entity.y / TILE);
  const tile = state.map.terrain[tileY * state.map.width + tileX] ?? 0;
  const baseSpeed = speedLimit ?? movement.speed;
  // Terrain, rain (content/src/weather.ts) and a crippled vehicle's damage
  // (#829) slow ground units only; ships and flyers ignore them. All three
  // percentages apply to the speed limit (a group's shared pace through a
  // passage, or the unit's own speed), and the product is rounded once, so
  // the order of the modifiers never matters. A group's pace comes from base
  // speeds, so one crippled vehicle falls behind instead of slowing the rest.
  const rainPercent = raining(state.tick) ? RAIN_SPEED_PERCENT : 100;
  const crippledPercent = isCrippled(entity) ? CRIPPLED_SPEED_PERCENT : 100;
  const terrainSpeed =
    domain === "ground"
      ? Math.max(
          1,
          Math.round(
            (baseSpeed *
              terrainSpeedPercent(tile) *
              rainPercent *
              crippledPercent) /
              1_000_000,
          ),
        )
      : baseSpeed;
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
  // A unit standing on a tile it could not enter (a Harvester on a deposit in
  // a snapshot from before deposits were solid, #288) may still move within
  // that one tile, so it can walk off it onto open ground. Every other tile,
  // and the map's edge, stays as closed to it as to any unit.
  const stuck = !canStand(state, domain, curTileX, curTileY, entity);
  // Terrain, water and elevation (#131) for a step to (x, y), ignoring units.
  const standable = (x: number, y: number): boolean => {
    const nextTileX = Math.floor(x / TILE);
    const nextTileY = Math.floor(y / TILE);
    if (stuck && nextTileX === curTileX && nextTileY === curTileY) return true;
    if (!canStand(state, domain, nextTileX, nextTileY, entity)) return false;
    return (
      domain !== "ground" ||
      canTraverseElevation(state, curTileX, curTileY, nextTileX, nextTileY)
    );
  };
  // The one rule for whether unit `e` keeps this unit from standing at
  // (x, y): same domain and overlapping, not one it may pass through (#226),
  // and not one it is already stepping away from. Crowd settling uses it too.
  const blocks = (x: number, y: number, e: Entity): boolean =>
    overlaps(x, y, e) &&
    !passesThrough(entity, e) &&
    !canCrush(state, entity, e) &&
    !movesApart(x, y, e);
  const index = spatialIndexFor(state);
  const unitRadius = DEFINITIONS[entity.kind].radius;
  const anyNear = (px: number, py: number, check: (e: Entity) => boolean) =>
    index
      ? someNearbyUnit(index, px, py, unitRadius, check)
      : state.entities.some(check);
  const canOccupy = (x: number, y: number): boolean =>
    standable(x, y) && !anyNear(x, y, (e) => blocks(x, y, e));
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
    // Clear of the units it slipped through: walk around them again. Only
    // once it has actually been inside one: a Harvester that earned the
    // permission while rocking between a backoff and an ordinary forward step
    // beside a wall would otherwise lose it on that ordinary step, every
    // time, and never get through (#288).
    if (
      isHarvester(entity.kind) &&
      route.blockedTicks >= HARVESTER_UNSTICK_TICKS &&
      anyNear(
        entity.x,
        entity.y,
        (e) =>
          !isHarvester(e.kind) &&
          e.owner === entity.owner &&
          overlaps(entity.x, entity.y, e),
      ) &&
      !anyNear(
        chosen.x,
        chosen.y,
        (e) => !isHarvester(e.kind) && overlaps(chosen!.x, chosen!.y, e),
      )
    )
      route.blockedTicks = 0;
  } else {
    // Deterministic sidesteps and backoff let head-on traffic yield without
    // physics timing. The side tried first alternates with the unit's place
    // among its own side's entities (in id order), so neighbours in a crowd
    // step different ways and the crowd settles (#183). A unit and its
    // half-turn twin hold the same place on their sides, while their ids
    // can differ in parity, so they step the mirrored way (a half turn
    // keeps left as left; #343).
    const sign = entityOrdinal(state, entity) % 2 === 0 ? 1 : -1;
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
    route.blockedTicks++;
    // #183: another unit already stands on the destination and an idle unit
    // blocks the way, so settle here instead of stepping back and forth
    // forever. Both checks use `blocks`, the same rule as the step itself,
    // so a unit this one may pass through (#226) never counts. An idle enemy
    // counts as a blocker on purpose: the unit settles and, now idle, fires
    // at it. Moving blockers and a free destination still get the sidesteps
    // and the re-plan around units, so traffic keeps flowing and free spots
    // are used.
    //
    // #228: a unit that re-planned around units WALLED_IN_REPLANS times
    // without getting closer is stuck, whether idle units wall in its free
    // destination or the crowd has spread past it. It settles within
    // STALL_REACH beside any blocker, idle or as stuck as itself: a blocker
    // that really moved away would have let it get closer.
    const step = { x: entity.x + dx, y: entity.y + dy };
    if (
      goal.kind === "point" &&
      goal.settleInCrowd &&
      route.blockedTicks >= REPLAN_TICKS &&
      standable(step.x, step.y)
    ) {
      const remaining = distance(entity, goal.destination);
      const occupiedArrival =
        remaining <= CROWD_ARRIVAL_DISTANCE &&
        anyNear(goal.destination.x, goal.destination.y, (e) =>
          blocks(goal.destination.x, goal.destination.y, e),
        ) &&
        anyNear(
          step.x,
          step.y,
          (e) => e.order.type === "idle" && blocks(step.x, step.y, e),
        );
      const stalledArrival =
        remaining <= STALL_REACH &&
        (entity.crowdStall?.replans ?? 0) >= WALLED_IN_REPLANS &&
        anyNear(step.x, step.y, (e) => blocks(step.x, step.y, e));
      if (occupiedArrival || stalledArrival) {
        route.path = [];
        route.pathGoal = "";
        return "arrived";
      }
    }
  }
  if (chosen) {
    entity.facing = Math.atan2(chosen.y - entity.y, chosen.x - entity.x);
    // The chassis turns only with its own forward steps (#633), never to aim
    // and never with a sidestep or backoff in traffic, so a blocked Tank
    // keeps its front armor toward where it was heading.
    if (direct && entity.hullFacing !== undefined)
      entity.hullFacing = entity.facing;
    entity.x = chosen.x;
    entity.y = chosen.y;
    relocateEntity(state, entity);
    if (DEFINITIONS[entity.kind].setupTicks) entity.movedAt = state.tick;
  }
  if (accepts(entity)) {
    route.path = [];
    route.pathGoal = "";
    return "arrived";
  }
  // An area or exact route keeps its final waypoint until it reaches the goal.
  // Within ARRIVAL_DISTANCE of a waypoint, a unit turns toward the next one,
  // but only if that shortcut is clear of blocked tiles too (#288): turning
  // early cuts the inside of a bend, and the route was checked from the
  // waypoint, not from here. Otherwise it walks on until it stands on the
  // waypoint (its last step is capped to land exactly there).
  if (
    ((goal.kind === "point" && !goal.exact) || route.path.length > 1) &&
    distance(entity, target) < ARRIVAL_DISTANCE &&
    (route.path.length <= 1 ||
      (entity.x === target.x && entity.y === target.y) ||
      lineIsClear(
        state,
        entity,
        route.path[1]!,
        routeClearance(entity),
        entity,
      ))
  )
    route.path.shift();
  return direct ? "moving" : "blocked";
}
