import {
  TILE,
  type CommandResult,
  type Entity,
  type GameState,
  type PlayerId,
} from "@bac/shared";
import {
  DEFINITIONS,
  OBSTACLE_CLEAR_TICKS,
  isClearableTerrain,
  tileCenter,
} from "@bac/content";
import { isUnit } from "../buildings/occupancy";
import { event } from "../events";
import { distance } from "../geometry";
import { advanceMoveOrder, setOrder } from "../orders";
import { move, moveIntoArea } from "./movement";
import { trenchAt } from "./trenches";
import { isExplored } from "./vision";

/** Working reach from an adjacent tile (including diagonals) to the obstacle center. */
const CLEAR_WORK_RANGE = Math.round(TILE * 1.55);

/** Rocks are clearable terrain; an owner's query also includes explored enemy trenches. */
export function isClearableTile(
  state: Readonly<GameState>,
  tileX: unknown,
  tileY: unknown,
  playerId?: PlayerId,
): boolean {
  if (
    typeof tileX !== "number" ||
    typeof tileY !== "number" ||
    !Number.isSafeInteger(tileX) ||
    !Number.isSafeInteger(tileY) ||
    tileX < 0 ||
    tileY < 0 ||
    tileX >= state.map.width ||
    tileY >= state.map.height
  )
    return false;
  // Keep the three-argument terrain query unchanged for existing callers.
  // Trench clearing needs an owner and must not reveal unexplored trenches.
  if (playerId !== undefined) {
    const trench = trenchAt(state, tileX, tileY);
    if (trench)
      return (
        trench.owner !== playerId && isExplored(state, playerId, tileX, tileY)
      );
  }
  return (
    state.map.id !== "copper-spring" &&
    isClearableTerrain(state.map.terrain[tileY * state.map.width + tileX] ?? 0)
  );
}

export function validateClearObstacle(
  state: Readonly<GameState>,
  playerId: PlayerId,
  entityIds: unknown,
  tileX: unknown,
  tileY: unknown,
): CommandResult {
  if (
    !Array.isArray(entityIds) ||
    entityIds.length < 1 ||
    entityIds.length > 200 ||
    entityIds.some((id) => !Number.isSafeInteger(id))
  )
    return { ok: false, reason: "Select at least one unit." };
  const units = entityIds.map((id) => state.entities.find((e) => e.id === id));
  if (units.some((e) => !e || e.owner !== playerId || !isUnit(e)))
    return { ok: false, reason: "Orders require your own units." };
  if (!units.some((e) => e && DEFINITIONS[e.kind].behavior === "clear"))
    return { ok: false, reason: "Select a Bulldozer to clear obstacles." };
  if (!isClearableTile(state, tileX, tileY, playerId))
    return {
      ok: false,
      reason:
        state.map.id === "copper-spring"
          ? "Copper Spring cliffs cannot be cleared."
          : "Choose a rock obstacle or enemy trench to clear.",
    };
  return { ok: true };
}

export function updateBulldozer(state: GameState, entity: Entity): void {
  if (entity.order.type === "clear") {
    const { tileX, tileY } = entity.order;
    if (!isClearableTile(state, tileX, tileY, entity.owner)) {
      setOrder(entity, { type: "idle" });
      return;
    }
    const target = tileCenter(tileX, tileY);
    if (distance(entity, target) <= CLEAR_WORK_RANGE) {
      if (entity.movement) {
        entity.movement.path = [];
        entity.movement.pathGoal = "";
        entity.movement.blockedTicks = 0;
      }
      entity.facing = Math.atan2(target.y - entity.y, target.x - entity.x);
      entity.clearProgress += 1;
      if (entity.clearProgress >= OBSTACLE_CLEAR_TICKS) {
        const trench = trenchAt(state, tileX, tileY);
        if (trench) state.trenches.splice(state.trenches.indexOf(trench), 1);
        else state.map.terrain[tileY * state.map.width + tileX] = 0;
        event(state, "obstacle-cleared", entity, target);
        setOrder(entity, { type: "idle" });
      }
      return;
    }
    entity.clearProgress = 0;
    const approach = moveIntoArea(
      state,
      entity,
      `clear:${tileX},${tileY}`,
      (point) => distance(point, target) <= CLEAR_WORK_RANGE,
    );
    if (approach === "unreachable") {
      event(state, "clear-unreachable", entity, target);
      setOrder(entity, { type: "idle" });
    }
    return;
  }
  entity.clearProgress = 0;
  if (entity.order.type === "move" || entity.order.type === "attack-move") {
    const result = move(state, entity, entity.order.destination, {
      settleInCrowd: true,
    });
    if (result === "arrived" || result === "unreachable")
      advanceMoveOrder(entity);
  }
}
