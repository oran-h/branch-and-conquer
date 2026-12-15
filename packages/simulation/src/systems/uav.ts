import type { Entity, GameState, Point } from "@bac/shared";
import { TILE } from "@bac/shared";
import { DEFINITIONS } from "@bac/content";
import type { DamageObserver } from "../entities";
import { headquarters } from "../entities";
import { advanceMoveOrder, setOrder } from "../orders";
import { updateCombatUnit } from "./combat";
import { type CombatPhase, heldInCombat, markCombatHeld } from "./combat-queue";
import { fly } from "./flight";
import { advancePatrol } from "./patrol";

/**
 * The UAV (#589). It flies straight, like every flyer. A move order takes it
 * to a point, which it then circles. It fires only at a target its player
 * orders, through the ordinary combat rules (range, facing, camouflage
 * reveal, damage), one munition per shot. With none left, or when sent home,
 * it flies to its headquarters, rearms there and returns to its circle.
 */

/**
 * Its circle around the loiter point, 3 tiles across each way: twelve
 * points as whole world units, so the path is the same on every machine.
 */
export const LOITER_POINTS: readonly Point[] = [
  { x: 3000, y: 0 },
  { x: 2598, y: 1500 },
  { x: 1500, y: 2598 },
  { x: 0, y: 3000 },
  { x: -1500, y: 2598 },
  { x: -2598, y: 1500 },
  { x: -3000, y: 0 },
  { x: -2598, y: -1500 },
  { x: -1500, y: -2598 },
  { x: 0, y: -3000 },
  { x: 1500, y: -2598 },
  { x: 2598, y: -1500 },
];

/** A point of the loiter circle, kept on the battlefield. */
function circlePoint(state: GameState, center: Point, step: number): Point {
  const offset = LOITER_POINTS[step % LOITER_POINTS.length]!;
  return {
    x: Math.max(0, Math.min(state.map.width * TILE - 1, center.x + offset.x)),
    y: Math.max(0, Math.min(state.map.height * TILE - 1, center.y + offset.y)),
  };
}

/** Sends a UAV home to rearm; it drops its current order. */
export function startRearm(entity: Entity): void {
  if (!entity.uav) return;
  entity.uav.returning = true;
  entity.uav.rearmUntil = null;
  setOrder(entity, { type: "idle" });
}

function flyHome(state: GameState, entity: Entity): void {
  const uav = entity.uav!;
  const load = DEFINITIONS[entity.kind].munitions!;
  const home = headquarters(state, entity.owner);
  // Without a headquarters it cannot rearm: it keeps flying its circle with
  // what it has left.
  if (!home) {
    uav.returning = false;
    uav.rearmUntil = null;
    return;
  }
  if (uav.rearmUntil === null) {
    if (fly(state, entity, home)) uav.rearmUntil = state.tick + load.rearmTicks;
    return;
  }
  if (state.tick < uav.rearmUntil) return;
  uav.munitions = load.load;
  uav.rearmUntil = null;
  uav.returning = false;
}

export function updateUav(
  state: GameState,
  entity: Entity,
  observer?: DamageObserver,
  phase: CombatPhase = "all",
): void {
  const uav = entity.uav!;
  // A new order before the rearm begins calls a UAV that still has
  // munitions back: the player changed their mind.
  if (
    uav.returning &&
    uav.rearmUntil === null &&
    uav.munitions > 0 &&
    entity.order.type !== "idle"
  )
    uav.returning = false;
  if (phase === "fire") {
    if (uav.returning) return;
    const order = entity.order;
    if (order.type !== "attack" && order.type !== "attack-garrison") return;
    if (uav.munitions <= 0) return;
    const before = entity.weapon!.nextAttack;
    updateCombatUnit(state, entity, observer, "fire");
    if (entity.weapon!.nextAttack !== before) {
      uav.munitions--;
      if (uav.munitions === 0) startRearm(entity);
      markCombatHeld(state, entity.id);
    }
    return;
  }
  if (phase === "move" && heldInCombat(state, entity.id)) return;
  if (uav.returning) {
    flyHome(state, entity);
    return;
  }
  const order = entity.order;
  if (order.type === "attack" || order.type === "attack-garrison") {
    if (uav.munitions <= 0) {
      setOrder(entity, { type: "idle" });
      return;
    }
    const before = entity.weapon!.nextAttack;
    // The ordinary combat rules close in on the target and fire at it.
    updateCombatUnit(state, entity, observer, phase);
    if (phase === "all" && entity.weapon!.nextAttack !== before) {
      uav.munitions--;
      if (uav.munitions === 0) startRearm(entity);
    }
    return;
  }
  if (order.type === "patrol") {
    advancePatrol(state, entity, order);
    return;
  }
  if (order.type === "move" || order.type === "attack-move") {
    // It never fires on the way: every target is the player's choice.
    if (fly(state, entity, order.destination)) {
      if (!entity.waypoints?.length) {
        uav.loiter = { x: order.destination.x, y: order.destination.y };
        uav.loiterStep = 0;
      }
      advanceMoveOrder(entity);
    }
    return;
  }
  if (!uav.loiter) return;
  if (fly(state, entity, circlePoint(state, uav.loiter, uav.loiterStep)))
    uav.loiterStep = (uav.loiterStep + 1) % LOITER_POINTS.length;
}

/**
 * Whether a restored entity's UAV state is one the game can produce: only
 * a UAV has it; munitions within its load; a loiter point on the
 * battlefield; a step on the circle; a rearm only while returning, from
 * now to one full rearm from now.
 */
export function uavStateValid(state: GameState, entity: Entity): boolean {
  const load = DEFINITIONS[entity.kind].munitions;
  const uav = entity.uav;
  if (!load) return uav === undefined;
  if (!uav || typeof uav !== "object") return false;
  const int = (value: unknown, min: number, max: number) =>
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= min &&
    value <= max;
  const loiter = uav.loiter;
  return (
    Object.keys(uav).length === 5 &&
    int(uav.munitions, 0, load.load) &&
    (loiter === null ||
      (typeof loiter === "object" &&
        int(loiter.x, 0, state.map.width * TILE - 1) &&
        int(loiter.y, 0, state.map.height * TILE - 1) &&
        Object.keys(loiter).length === 2)) &&
    int(uav.loiterStep, 0, LOITER_POINTS.length - 1) &&
    typeof uav.returning === "boolean" &&
    (uav.rearmUntil === null ||
      // A rearm completes on its tick, so one in the past never exists.
      (uav.returning &&
        int(uav.rearmUntil, state.tick, state.tick + load.rearmTicks)))
  );
}
