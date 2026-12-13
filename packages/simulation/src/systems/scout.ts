import {
  TICKS_PER_SECOND,
  TILE,
  type Entity,
  type GameState,
  type Point,
} from "@bac/shared";
import { distance, playerSlot } from "../geometry";
import { observe } from "../observation";
import { advanceMoveOrder, setOrder } from "../orders";
import { findPathTo } from "../pathfinding";
import { move } from "./movement";

const NO_PROGRESS_TICKS = 3 * TICKS_PER_SECOND;
const RETRY_TICKS = TICKS_PER_SECOND;
const SKIP_TICKS = 5 * TICKS_PER_SECOND;

type Navigation = NonNullable<Entity["scoutNavigation"]>;

function tileIndex(point: Point, width: number): number {
  return Math.floor(point.y / TILE) * width + Math.floor(point.x / TILE);
}

function remainingRouteDistance(entity: Entity, destination: Point): number {
  let previous: Point = entity;
  let remaining = 0;
  for (const waypoint of entity.movement?.path ?? []) {
    remaining += distance(previous, waypoint);
    previous = waypoint;
  }
  return Math.round(remaining + distance(previous, destination));
}

function scoutDestination(
  state: GameState,
  entity: Entity,
  skipped: Navigation["skipped"],
): Point | undefined {
  const explored = playerSlot(state.explored, entity.owner);
  if (!explored.includes(0)) return;
  const { width } = state.map;
  const start = tileIndex(entity, width);
  // Select a route using known structures and trenches. Actual movement
  // still obeys the world's collision and elevation rules.
  const seen = observe(state, entity.owner);
  return findPathTo(
    seen,
    entity,
    (point) => {
      const tile = tileIndex(point, width);
      return tile !== start && tile !== skipped?.tile && explored[tile] === 0;
    },
    undefined,
    entity,
  ).at(-1);
}

/**
 * Owns idle and movement orders after Scout production enables autonomy.
 * An explicit replacement order clears this plan through setOrder.
 */
function updateScoutNavigation(state: GameState, entity: Entity): boolean {
  const navigation = entity.scoutNavigation;
  if (!navigation) return false;
  if (entity.order.type === "move") {
    const destination = entity.order.destination;
    const result = move(state, entity, destination, { observedPath: true });
    if (result === "moving" || result === "blocked") {
      // A unit stepping backwards then forwards can report "moving" without
      // making headway. Measure the remaining path, including any detour.
      const remaining = remainingRouteDistance(entity, destination);
      if (
        !navigation.progress ||
        remaining <= navigation.progress.remaining - TILE / 10
      )
        navigation.progress = { remaining, tick: state.tick };
      if (state.tick - navigation.progress.tick < NO_PROGRESS_TICKS)
        return true;
    }

    if (entity.waypoints?.length) {
      advanceMoveOrder(entity);
      return true;
    }
    const skipped =
      result === "arrived"
        ? navigation.skipped
        : {
            tile: tileIndex(destination, state.map.width),
            until: state.tick + SKIP_TICKS,
          };
    setOrder(entity, { type: "idle" });
    entity.scoutNavigation = skipped ? { skipped } : {};
    return true;
  }
  if (entity.order.type !== "idle") return false;
  if ((navigation.retryAt ?? 0) > state.tick) return true;

  const previous = navigation.skipped;
  const skipped =
    previous && previous.until > state.tick ? previous : undefined;
  const destination = scoutDestination(state, entity, skipped);
  const next: Navigation = skipped ? { skipped } : {};
  if (destination) setOrder(entity, { type: "move", destination });
  else next.retryAt = state.tick + RETRY_TICKS;
  entity.scoutNavigation = next;
  return true;
}

export function updateScout(state: GameState, entity: Entity): void {
  if (updateScoutNavigation(state, entity)) return;
  if (entity.order.type !== "move" && entity.order.type !== "attack-move")
    return;
  const result = move(state, entity, entity.order.destination, {
    settleInCrowd: true,
  });
  if (result === "arrived" || result === "unreachable")
    advanceMoveOrder(entity);
}

export function scoutNavigationValid(
  state: Readonly<GameState>,
  entity: Readonly<Entity>,
): boolean {
  if (!Object.hasOwn(entity, "scoutNavigation")) return true;
  const navigation = entity.scoutNavigation;
  if (
    !navigation ||
    typeof navigation !== "object" ||
    Array.isArray(navigation) ||
    entity.kind !== "scout" ||
    (entity.order?.type !== "move" && entity.order?.type !== "idle")
  )
    return false;

  const { progress, retryAt, skipped } = navigation;
  return (
    (progress === undefined ||
      (progress &&
        entity.order.type === "move" &&
        Number.isSafeInteger(progress.remaining) &&
        progress.remaining >= 0 &&
        Number.isSafeInteger(progress.tick) &&
        progress.tick >= 0 &&
        progress.tick <= state.tick)) &&
    (retryAt === undefined ||
      (entity.order.type === "idle" &&
        Number.isSafeInteger(retryAt) &&
        retryAt >= 0 &&
        retryAt <= state.tick + RETRY_TICKS)) &&
    (skipped === undefined ||
      (skipped &&
        Number.isSafeInteger(skipped.tile) &&
        skipped.tile >= 0 &&
        skipped.tile < state.map.width * state.map.height &&
        Number.isSafeInteger(skipped.until) &&
        skipped.until >= 0 &&
        skipped.until <= state.tick + SKIP_TICKS))
  );
}
