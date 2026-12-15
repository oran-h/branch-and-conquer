import type { Entity, GameState, Point } from "@bac/shared";
import { TILE } from "@bac/shared";
import {
  DEFINITIONS,
  FOOTPRINT,
  REPAIR_DEPOT,
  domainOf,
  targetClass,
  tileCenter,
} from "@bac/content";
import type { DamageObserver } from "../entities";
import { isUnit, tileOf } from "../buildings/occupancy";
import { walkable } from "../pathfinding";
import { canTraverseElevation } from "../topography";
import { setOrder } from "../orders";
import { holdAndFire } from "./combat";
import type { CombatPhase } from "./combat-queue";
import { moveIntoArea } from "./movement";
import { pointFree } from "./passengers";
import { releasePin } from "./pin";

/**
 * A ground vehicle that may drive into a Repair Depot (#747): a living
 * Tank, Attack Jeep, Artillery, Flak Truck, Harvester, Bulldozer or Troop
 * Transport on the surface. Ships have the Port; a Troop Transport must be
 * empty, so nobody rides along unseen.
 */
export function canEnterRepairDepot(unit: Entity): boolean {
  return (
    unit.health > 0 &&
    isUnit(unit) &&
    !unit.tunnel &&
    !unit.uav &&
    !unit.passengers?.length &&
    targetClass(unit.kind) === "vehicle" &&
    domainOf(unit.kind) === "ground"
  );
}

/** The owner's finished, living Repair Depot with this id, if it is one. */
export function repairDepotOf(
  state: Readonly<GameState>,
  owner: number,
  id: unknown,
): Entity | undefined {
  return state.entities.find(
    (e) =>
      e.id === id &&
      e.owner === owner &&
      e.kind === "repair-depot" &&
      e.health > 0 &&
      e.construction === 0,
  );
}

/** Health one repair pulse restores to a vehicle of `maxHealth`. */
export function repairDepotAmount(maxHealth: number): number {
  return Math.ceil((maxHealth * REPAIR_DEPOT.percent) / 100);
}

/**
 * A vehicle ordered into a Repair Depot (#747), in its own update and so in
 * stable entity order. It drives to the depot's edge; there it enters if the
 * bay is free, or waits beside it keeping its order, so vehicles take turns
 * in entity order. While it waits it holds position and fires at enemies in
 * range, like Hold Position, without leaving its place in line. The order ends when the depot is gone, the vehicle can no
 * longer enter, it is already whole, or the depot cannot be reached.
 * Entering leaves the field: the vehicle keeps its id, owner and health.
 */
export function approachRepairDepot(
  state: GameState,
  unit: Entity,
  observer?: DamageObserver,
  phase: CombatPhase = "all",
): void {
  const order = unit.order;
  if (order.type !== "enter-repair-depot") return;
  const depot = repairDepotOf(state, unit.owner, order.depotId);
  if (phase === "fire") {
    if (!depot || !canEnterRepairDepot(unit) || unit.health >= unit.maxHealth) {
      return;
    }
    const reach = DEFINITIONS[depot.kind].radius + TILE;
    if (
      depot.repairBay &&
      Math.hypot(unit.x - depot.x, unit.y - depot.y) <= reach
    ) {
      holdAndFire(state, unit, observer, "fire");
    }
    return;
  }
  if (!depot || !canEnterRepairDepot(unit) || unit.health >= unit.maxHealth) {
    setOrder(unit, { type: "idle" });
    return;
  }
  const reach = DEFINITIONS[depot.kind].radius + TILE;
  const beside = (p: { x: number; y: number }) =>
    Math.hypot(p.x - depot.x, p.y - depot.y) <= reach;
  if (!beside(unit)) {
    if (
      moveIntoArea(state, unit, `repair-depot:${depot.id}`, beside) ===
      "unreachable"
    )
      setOrder(unit, { type: "idle" });
    return;
  }
  // Another vehicle is inside: wait here, defending this spot, and take the
  // next turn.
  if (depot.repairBay) {
    if (phase === "all") holdAndFire(state, unit, observer, "all");
    return;
  }
  setOrder(unit, { type: "idle" });
  // Going inside leaves the field, as boarding does (#392, #423), and ends
  // an Iron Curtain (#810).
  releasePin(state, unit);
  delete unit.burn;
  delete unit.ironCurtain;
  unit.camouflagedUntil = 0;
  unit.camouflageProgress = 0;
  unit.lastAttackerId = null;
  unit.lastAttackedTick = -1;
  unit.x = depot.x;
  unit.y = depot.y;
  depot.repairBay = unit;
  state.entities = state.entities.filter((e) => e !== unit);
}

/**
 * Cardinal steps only, so an exit never cuts a corner between blocked tiles.
 * The front (+y, where the door is drawn) comes first, then the sides, then
 * the back, so a vehicle drives out of the door when it can.
 */
const EXIT_STEPS = [
  [0, 1],
  [-1, 0],
  [1, 0],
  [0, -1],
] as const;

/**
 * Where `unit` may leave `depot` (#747): tile centres on the two rings just
 * outside its footprint that a ground vehicle can actually drive to from
 * inside. A bounded flood fill starts on the depot's centre tile, crosses
 * the hangar floor to its edge, then takes only legal ground steps
 * (`walkable`: no wall, rock or trench; `canTraverseElevation`: no cliff,
 * ramps allowed), so a vehicle never comes out beyond a sealed ring or on
 * the far side of a cliff. Tiles come in the order the fill reaches them,
 * the nearest along the way out first, from the door side: a fixed order.
 * Empty when every exit is blocked: the vehicle then stays inside.
 */
export function depotExitSlots(
  state: GameState,
  depot: Entity,
  unit: Entity,
): Point[] {
  const half = FOOTPRINT["repair-depot"];
  const reach = half + 2;
  const { tileX, tileY } = tileOf(depot);
  const { width } = state.map;
  const ring = (x: number, y: number) =>
    Math.max(Math.abs(x - tileX), Math.abs(y - tileY));
  const reachable = new Set([tileY * width + tileX]);
  const queue = [{ x: tileX, y: tileY }];
  for (let i = 0; i < queue.length; i++) {
    const { x, y } = queue[i]!;
    for (const [dx, dy] of EXIT_STEPS) {
      const nx = x + dx,
        ny = y + dy;
      const key = ny * width + nx;
      if (ring(nx, ny) > reach || reachable.has(key)) continue;
      // Across the hangar floor, then out only by legal ground steps; never
      // back in through another side.
      const legal =
        ring(nx, ny) <= half
          ? ring(x, y) <= half
          : walkable(state, nx, ny, unit);
      if (!legal || !canTraverseElevation(state, x, y, nx, ny)) continue;
      reachable.add(key);
      queue.push({ x: nx, y: ny });
    }
  }
  return queue
    .filter(({ x, y }) => ring(x, y) > half)
    .map(({ x, y }) => tileCenter(x, y));
}

/**
 * Puts the vehicle inside `depot` back on the field, on the first free tile
 * it can legally drive to just outside the footprint (`depotExitSlots`),
 * idle. Returns false, leaving it inside, when no such tile is free.
 */
export function releaseRepairBay(state: GameState, depot: Entity): boolean {
  const unit = depot.repairBay;
  if (!unit) return false;
  const slot = depotExitSlots(state, depot, unit).find((point) =>
    pointFree(state, point, unit),
  );
  if (!slot) return false;
  unit.x = slot.x;
  unit.y = slot.y;
  setOrder(unit, { type: "idle" });
  if (DEFINITIONS[unit.kind].setupTicks) unit.movedAt = state.tick;
  state.entities.push(unit);
  delete depot.repairBay;
  return true;
}

/**
 * Repairs the vehicle in every living Repair Depot (#747): on ticks
 * divisible by `REPAIR_DEPOT.intervalTicks` it regains `REPAIR_DEPOT.percent`
 * of its maximum health, rounded up and never past full, for free. A whole
 * vehicle drives out to a free tile, or waits inside until one clears. The
 * rhythm comes from the tick count, so snapshots need no extra state.
 */
export function resolveRepairDepots(state: GameState): void {
  const pulse = state.tick % REPAIR_DEPOT.intervalTicks === 0;
  for (const depot of [...state.entities]) {
    const unit = depot.repairBay;
    if (!unit || depot.health <= 0) continue;
    if (pulse && unit.health < unit.maxHealth)
      unit.health = Math.min(
        unit.maxHealth,
        unit.health + repairDepotAmount(unit.maxHealth),
      );
    if (unit.health >= unit.maxHealth) releaseRepairBay(state, depot);
  }
}

/** Vehicles inside the player's Repair Depots; they still count against the unit limit. */
export function countRepairDepotOccupants(
  state: Readonly<GameState>,
  owner: number,
): number {
  return state.entities.reduce(
    (sum, e) => (e.owner === owner && e.repairBay ? sum + 1 : sum),
    0,
  );
}

/** The vehicles inside Repair Depots, for snapshot checks. */
export function repairBayOccupants(state: Readonly<GameState>): Entity[] {
  return state.entities.flatMap((e) => (e.repairBay ? [e.repairBay] : []));
}

/**
 * A destroyed Repair Depot (#747) takes the vehicle inside with it: it is
 * lost and counted as a lost unit, like a strongpoint's occupants, with no
 * public event that would reveal what was inside.
 */
export function loseRepairBay(state: GameState, depot: Entity): void {
  if (!depot.repairBay) return;
  state.players[depot.owner].lost++;
  delete depot.repairBay;
}

/**
 * Rejects a snapshot whose Repair Depots hold anything the game cannot
 * produce (#747): only a finished Repair Depot holds a vehicle, and only one
 * living, idle ground vehicle of the depot's owner that could enter, with no
 * waypoints, nothing nested inside, and a unique id not also on the field,
 * aboard a transport or in the cable car.
 */
export function restoreRepairBays(state: GameState): void {
  const invalid = () => new Error("Invalid Repair Depot occupant in snapshot");
  const ids = new Set([
    ...state.entities.map((e) => e?.id),
    ...state.entities.flatMap((e) => e?.passengers ?? []).map((e) => e?.id),
    ...(state.cableCar?.journey?.passengers ?? []).map((e) => e?.id),
  ]);
  for (const depot of state.entities) {
    if (!depot || !Object.hasOwn(depot, "repairBay")) continue;
    const unit = depot.repairBay;
    if (
      depot.kind !== "repair-depot" ||
      depot.construction !== 0 ||
      !unit ||
      typeof unit !== "object" ||
      !Object.hasOwn(DEFINITIONS, unit.kind) ||
      !canEnterRepairDepot(unit) ||
      unit.owner !== depot.owner ||
      unit.order?.type !== "idle" ||
      (Array.isArray(unit.waypoints) && unit.waypoints.length > 0) ||
      unit.repairBay !== undefined ||
      unit.passengers !== undefined ||
      // Entering clears a burn (approachRepairDepot), so a vehicle inside
      // never carries one (#915). An Iron Curtain is refused for every
      // contained unit by the general entity checks in serialization.ts.
      Object.hasOwn(unit, "burn") ||
      !Number.isSafeInteger(unit.id) ||
      unit.id < 1 ||
      unit.id >= state.nextId ||
      ids.has(unit.id)
    )
      throw invalid();
    ids.add(unit.id);
  }
}
