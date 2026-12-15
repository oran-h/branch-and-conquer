import {
  DEFINITIONS,
  domainOf,
  tileCenter,
  transportAvailableInMode,
} from "@bac/content";
import type { Entity, GameState, Point } from "@bac/shared";
import { isGroundUnit, tileOf } from "../buildings/occupancy";
import { distance } from "../geometry";
import { setOrder } from "../orders";
import { walkable } from "../pathfinding";
import { canTraverseElevation } from "../topography";
import { ARRIVAL_DISTANCE, move } from "./movement";
import { approachNavalTransport, navalLandingSlots } from "./naval-passengers";
import { releasePin } from "./pin";

/** Only a Sentinel boards a Troop Transport (#392). */
export function canBoard(entity: Entity): boolean {
  return entity.health > 0 && !entity.tunnel && entity.kind === "soldier";
}

/** How many passengers `transport` can carry; 0 for a kind that carries none. */
export function seatsOf(transport: Entity): number {
  return DEFINITIONS[transport.kind].transport?.capacity ?? 0;
}

export function freeSeats(transport: Entity): number {
  return seatsOf(transport) - (transport.passengers?.length ?? 0);
}

/** The owner's living transport with this id, if it is one. */
export function transportOf(
  state: GameState,
  owner: number,
  id: unknown,
): Entity | undefined {
  return state.entities.find(
    (e) =>
      e.id === id &&
      e.owner === owner &&
      e.health > 0 &&
      !e.tunnel &&
      transportAvailableInMode(e.kind, state.mode) &&
      seatsOf(e) > 0,
  );
}

/**
 * A Sentinel ordered aboard walks to its transport and boards on reaching it:
 * it leaves the field, keeping its id, owner and health, and sits in the
 * transport's passengers. The order is dropped, and the Sentinel stays where
 * it is, when the transport is gone or full by the time it gets there.
 */
export function approachTransport(state: GameState, unit: Entity): void {
  const order = unit.order;
  if (order.type !== "board-transport") return;
  const transport = transportOf(state, unit.owner, order.transportId);
  if (!transport || freeSeats(transport) <= 0 || !canBoard(unit)) {
    setOrder(unit, { type: "idle" });
    return;
  }
  const reach =
    DEFINITIONS[unit.kind].radius +
    DEFINITIONS[transport.kind].radius +
    ARRIVAL_DISTANCE;
  const naval = domainOf(transport.kind) === "water";
  const ready = naval
    ? approachNavalTransport(state, unit, transport)
    : distance(unit, transport) <= reach;
  if (ready) {
    setOrder(unit, { type: "idle" });
    releasePin(state, unit);
    delete unit.burn;
    // Boarding leaves the field, and its Iron Curtain with it (#810).
    delete unit.ironCurtain;
    (transport.passengers ??= []).push(unit);
    state.entities = state.entities.filter((e) => e !== unit);
    return;
  }
  if (!naval) move(state, unit, transport);
}

/** Tiles around a transport, nearest ring first, in a fixed order. */
const UNLOAD_RINGS = 2;
const UNLOAD_STEPS = [
  [0, -1],
  [-1, 0],
  [1, 0],
  [0, 1],
] as const;

/**
 * Whether `unit` could stand at `point` without overlapping a ground unit of
 * its domain. A Repair Depot checks its exits with it too (#747).
 */
export function pointFree(
  state: GameState,
  point: Point,
  unit: Entity,
): boolean {
  return !state.entities.some(
    (other) =>
      other.id !== unit.id &&
      other.health > 0 &&
      isGroundUnit(other) &&
      domainOf(other.kind) === domainOf(unit.kind) &&
      distance(other, point) <
        DEFINITIONS[other.kind].radius +
          DEFINITIONS[unit.kind].radius +
          ARRIVAL_DISTANCE,
  );
}

/** Locally reachable tile centers, keeping the existing ring/boarding order.
 * Ground exits need a connected route inside the two-ring unloading area.
 * Cardinal steps also prevent diagonal corner cutting: any legal diagonal
 * ground step has a legal cardinal route through its open side tiles.
 * Boats retain their separate water-to-shore transition. */
function unloadSlots(state: GameState, transport: Entity): Point[] {
  if (domainOf(transport.kind) === "water")
    return navalLandingSlots(state, transport);
  const { tileX, tileY } = tileOf(transport);
  const { width } = state.map;
  const reachable = new Set([tileY * width + tileX]);
  const queue = [{ x: tileX, y: tileY }];
  for (let i = 0; i < queue.length; i++) {
    const { x, y } = queue[i]!;
    for (const [dx, dy] of UNLOAD_STEPS) {
      const nx = x + dx,
        ny = y + dy;
      const key = ny * width + nx;
      if (
        Math.max(Math.abs(nx - tileX), Math.abs(ny - tileY)) > UNLOAD_RINGS ||
        reachable.has(key) ||
        !walkable(state, nx, ny) ||
        !canTraverseElevation(state, x, y, nx, ny)
      )
        continue;
      reachable.add(key);
      queue.push({ x: nx, y: ny });
    }
  }
  const slots: Point[] = [];
  for (let ring = 1; ring <= UNLOAD_RINGS; ring++)
    for (let dy = -ring; dy <= ring; dy++)
      for (let dx = -ring; dx <= ring; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== ring) continue;
        if (
          walkable(state, tileX + dx, tileY + dy) &&
          reachable.has((tileY + dy) * width + tileX + dx)
        )
          slots.push(tileCenter(tileX + dx, tileY + dy));
      }
  return slots;
}

/**
 * Puts the transport's passengers back on the field, in boarding order, each
 * on the first free tile around it, and returns how many were placed. The
 * ones that find no free tile stay aboard. `healthPercent` scales each one's
 * health (never below 1), for a transport that was destroyed.
 */
export function unloadPassengers(
  state: GameState,
  transport: Entity,
  healthPercent = 100,
): number {
  const aboard = transport.passengers ?? [];
  const slots = unloadSlots(state, transport);
  let placed = 0;
  for (const unit of [...aboard]) {
    const index = slots.findIndex((point) => pointFree(state, point, unit));
    if (index < 0) break;
    const [point] = slots.splice(index, 1);
    unit.x = point!.x;
    unit.y = point!.y;
    unit.health = Math.max(1, Math.floor((unit.health * healthPercent) / 100));
    setOrder(unit, { type: "idle" });
    state.entities.push(unit);
    aboard.splice(aboard.indexOf(unit), 1);
    placed++;
  }
  if (aboard.length === 0) delete transport.passengers;
  return placed;
}

/** Whether at least one passenger could be put down right now. */
export function canUnload(state: GameState, transport: Entity): boolean {
  const first = transport.passengers?.[0];
  return (
    transportAvailableInMode(transport.kind, state.mode) &&
    !!first &&
    unloadSlots(state, transport).some((point) =>
      pointFree(state, point, first),
    )
  );
}

/** Passengers aboard the player's transports; they still count against the unit limit. */
export function countTransportPassengers(
  state: Readonly<GameState>,
  owner: number,
): number {
  return state.entities.reduce(
    (sum, e) => (e.owner === owner ? sum + (e.passengers?.length ?? 0) : sum),
    0,
  );
}

/**
 * Rejects a snapshot whose transports carry anyone the game cannot produce
 * (#392): passengers only on a transport, at most its capacity, each a living
 * idle Sentinel of the transport's owner with a unique id that is not also on
 * the field, and nothing nested inside a passenger.
 */
export function restoreTransports(state: GameState): void {
  const invalid = () => new Error("Invalid transport passengers in snapshot");
  const ids = new Set(state.entities.map((e) => e?.id));
  for (const entity of state.entities) {
    if (!entity || !Object.hasOwn(entity, "passengers")) continue;
    const aboard = entity.passengers;
    if (
      !Array.isArray(aboard) ||
      !transportAvailableInMode(entity.kind, state.mode) ||
      aboard.length < 1 ||
      aboard.length > seatsOf(entity)
    )
      throw invalid();
    for (const unit of aboard) {
      if (
        !unit ||
        typeof unit !== "object" ||
        !canBoard(unit) ||
        unit.owner !== entity.owner ||
        unit.order?.type !== "idle" ||
        unit.passengers !== undefined ||
        unit.uav !== undefined ||
        !Number.isSafeInteger(unit.id) ||
        unit.id < 1 ||
        unit.id >= state.nextId ||
        ids.has(unit.id)
      )
        throw invalid();
      ids.add(unit.id);
    }
  }
}

/** Share of its health a Sentinel keeps when its transport is destroyed. */
export const WRECK_HEALTH_PERCENT = 50;

/**
 * A destroyed transport (#392) puts its passengers on free tiles around it
 * with `WRECK_HEALTH_PERCENT` of their health. Those that find no free tile
 * are lost, and counted as lost units.
 */
export function releaseWreckage(state: GameState, transport: Entity): void {
  if (!transport.passengers?.length) return;
  unloadPassengers(state, transport, WRECK_HEALTH_PERCENT);
  state.players[transport.owner].lost += transport.passengers?.length ?? 0;
  delete transport.passengers;
}
