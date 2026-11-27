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

/** Working reach from an adjacent tile (including diagonals) to the obstacle center. */
const CLEAR_WORK_RANGE = Math.round(TILE * 1.55);

export function isClearableTile(
  state: Readonly<GameState>,
  tileX: unknown,
  tileY: unknown,
): boolean {
  if (
    state.map.id === "copper-spring" ||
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
  return isClearableTerrain(
    state.map.terrain[tileY * state.map.width + tileX] ?? 0,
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
  if (!isClearableTile(state, tileX, tileY))
    return {
      ok: false,
      reason:
        state.map.id === "copper-spring"
          ? "Copper Spring cliffs cannot be cleared."
          : "Choose a rock obstacle to clear.",
    };
  return { ok: true };
}

export function updateBulldozer(state: GameState, entity: Entity): void {
  if (entity.order.type === "clear") {
    const { tileX, tileY } = entity.order;
    if (!isClearableTile(state, tileX, tileY)) {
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
        state.map.terrain[tileY * state.map.width + tileX] = 0;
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
