import { DEFINITIONS, tileCenter, isInfantry } from "@bac/content";
import {
  TICKS_PER_SECOND,
  type CableCarStation,
  type CableCarState,
  type CommandResult,
  type Entity,
  type GameCommand,
  type GameState,
  type PlayerId,
  type Point,
} from "@bac/shared";
import { isGroundUnit, tileOf } from "../buildings/occupancy";
import { distance } from "../geometry";
import { canObserve, pointExplored } from "../observation";
import { setOrder } from "../orders";
import { findPath, walkable } from "../pathfinding";
import { ARRIVAL_DISTANCE, move } from "./movement";
import { isFrozen, releasePin } from "./pin";

export const CABLE_CAR_CAPACITY = 4;
const TRAVEL_TICKS = 5 * TICKS_PER_SECOND;
const BOARDING_TICKS = 3 * TICKS_PER_SECOND;
const PLATFORM_OFFSETS = [
  [0, 0],
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
  [1, -1],
  [1, 1],
  [-1, 1],
  [-1, -1],
] as const;

type BoardCommand = Extract<GameCommand, { type: "board-cable-car" }>;

export function canRideCableCar(entity: Entity): boolean {
  return entity.health > 0 && !entity.tunnel && isInfantry(entity.kind);
}

export function countCableCarPassengers(
  state: Readonly<GameState>,
  player: PlayerId,
): number {
  return (
    state.cableCar?.journey?.passengers.filter((unit) => unit.owner === player)
      .length ?? 0
  );
}

export function validateCableCarBoarding(
  state: GameState,
  player: PlayerId,
  station: unknown,
  ids: unknown,
): CommandResult {
  if (
    (station !== 0 && station !== 1) ||
    !state.map.cableCar ||
    !pointExplored(state, player, state.map.cableCar.stations[station])
  )
    return { ok: false, reason: "Choose a visible cable car station." };
  if (
    !Array.isArray(ids) ||
    ids.length < 1 ||
    ids.length > CABLE_CAR_CAPACITY ||
    ids.some((id) => !Number.isSafeInteger(id)) ||
    new Set(ids).size !== ids.length
  )
    return { ok: false, reason: "Select up to four infantry to board." };
  for (const id of ids) {
    const entity = state.entities.find((unit) => unit.id === id);
    if (!entity || entity.owner !== player || !canRideCableCar(entity))
      return {
        ok: false,
        reason: "Only your infantry can board the cable car.",
      };
  }
  return { ok: true };
}

function platformSlots(state: GameState, station: Point): Point[] {
  const { tileX, tileY } = tileOf(station);
  return PLATFORM_OFFSETS.flatMap(([dx, dy]) =>
    walkable(state, tileX + dx, tileY + dy)
      ? [tileCenter(tileX + dx, tileY + dy)]
      : [],
  );
}

function positionFree(state: GameState, point: Point, unit: Entity): boolean {
  return !state.entities.some(
    (other) =>
      other.id !== unit.id &&
      other.health > 0 &&
      isGroundUnit(other) &&
      distance(other, point) <
        DEFINITIONS[other.kind].radius +
          DEFINITIONS[unit.kind].radius +
          ARRIVAL_DISTANCE,
  );
}

/** Planning uses the same entity visibility as the issuing player's view. */
function boardingState(state: GameState, player: PlayerId): GameState {
  return {
    ...state,
    entities: state.entities.filter((unit) => canObserve(state, player, unit)),
  };
}

function reservedBoardingSlots(
  state: GameState,
  station: CableCarStation,
  excluded: ReadonlySet<number>,
): Point[] {
  return state.entities.flatMap((unit) =>
    unit.health > 0 &&
    !excluded.has(unit.id) &&
    unit.order.type === "board-cable-car" &&
    unit.order.station === station
      ? [unit.order.destination]
      : [],
  );
}

function reserveBoardingSlot(
  state: GameState,
  unit: Entity,
  station: CableCarStation,
  slots: Point[],
  reserved: Point[],
): Point | undefined {
  const destination = slots
    .filter(
      (slot) =>
        !reserved.some(({ x, y }) => x === slot.x && y === slot.y) &&
        positionFree(state, slot, unit),
    )
    .sort((a, b) => distance(unit, a) - distance(unit, b))
    .find((slot) => findPath(state, unit, slot).length > 0);
  if (!destination) return;
  reserved.push(destination);
  setOrder(unit, { type: "board-cable-car", station, destination });
  return destination;
}

export function applyCableCarBoarding(
  state: GameState,
  command: BoardCommand,
): void {
  const stations = state.map.cableCar?.stations;
  if (!stations) return;
  const known = boardingState(state, command.playerId);
  const ids = new Set(command.entityIds);
  const slots = platformSlots(known, stations[command.station]);
  const units = known.entities
    .filter(
      (unit) =>
        ids.has(unit.id) &&
        unit.owner === command.playerId &&
        canRideCableCar(unit),
    )
    .sort((a, b) => a.id - b.id);
  const reserved = reservedBoardingSlots(known, command.station, ids);
  for (const unit of units)
    reserveBoardingSlot(known, unit, command.station, slots, reserved);
}

function slotIsWalkable(state: GameState, point: Point): boolean {
  const { tileX, tileY } = tileOf(point);
  return walkable(state, tileX, tileY);
}

export function approachCableCar(state: GameState, unit: Entity): void {
  const order = unit.order;
  const stations = state.map.cableCar?.stations;
  if (order.type !== "board-cable-car" || !stations) return;
  if (slotIsWalkable(state, order.destination)) {
    move(state, unit, order.destination);
    return;
  }
  const known = boardingState(state, unit.owner);
  const destination = slotIsWalkable(known, order.destination)
    ? order.destination
    : reserveBoardingSlot(
        known,
        unit,
        order.station,
        platformSlots(known, stations[order.station]),
        reservedBoardingSlots(known, order.station, new Set([unit.id])),
      );
  // Movement and unloading still use the full state for physical collisions.
  if (destination) move(state, unit, destination);
}

function readyToBoard(state: GameState, station: CableCarStation): Entity[] {
  return state.entities
    .filter(
      (unit) =>
        !isFrozen(state, unit) &&
        canRideCableCar(unit) &&
        unit.order.type === "board-cable-car" &&
        unit.order.station === station &&
        distance(unit, unit.order.destination) < ARRIVAL_DISTANCE &&
        slotIsWalkable(state, unit.order.destination),
    )
    .sort((a, b) => a.id - b.id);
}

/**
 * "done" when every rider got off. "waiting" when some riders stay aboard
 * because the tiles they could stand on are taken by units for now.
 * "sealed" when no platform tile can be stood on at all (trenches,
 * structures, terrain), so waiting would never end (#827).
 */
type UnloadResult = "done" | "waiting" | "sealed";

function unload(
  state: GameState,
  station: Point,
  journey: NonNullable<CableCarState["journey"]>,
): UnloadResult {
  const { tileX, tileY } = tileOf(station);
  const taken = new Set<number>();
  const landing: [Entity, Point][] = [];
  const aboard: Entity[] = [];
  let standable = false;
  for (const unit of journey.passengers) {
    // Each rider is its own mover, so it can step into its team's trench.
    const index = PLATFORM_OFFSETS.findIndex(([dx, dy], i) => {
      if (!walkable(state, tileX + dx, tileY + dy, unit)) return false;
      standable = true;
      return (
        !taken.has(i) &&
        positionFree(state, tileCenter(tileX + dx, tileY + dy), unit)
      );
    });
    if (index < 0) {
      aboard.push(unit);
      continue;
    }
    taken.add(index);
    const [dx, dy] = PLATFORM_OFFSETS[index]!;
    landing.push([unit, tileCenter(tileX + dx, tileY + dy)]);
  }
  // Riders who fit get off now instead of all of them waiting for room.
  for (const [unit, { x, y }] of landing) {
    unit.x = x;
    unit.y = y;
    // The ride moved the unit: a weapon that needs setting up (#253) sets
    // up again at the new station instead of counting the trip as standing.
    if (DEFINITIONS[unit.kind].setupTicks) unit.movedAt = state.tick;
    state.entities.push(unit);
  }
  journey.passengers = aboard;
  if (aboard.length === 0) return "done";
  return standable ? "waiting" : "sealed";
}

export function resolveCableCar(state: GameState): void {
  const stations = state.map.cableCar?.stations;
  if (!stations) return;
  const cableCar: CableCarState = (state.cableCar ??= { station: 0 });
  const journey = cableCar.journey;
  if (journey) {
    if (state.tick < journey.arrivesAt) return;
    const result = unload(state, stations[journey.destination], journey);
    if (result === "done") {
      cableCar.station = journey.destination;
      delete cableCar.journey;
    } else if (result === "sealed") {
      // Nobody can ever get off here, so the cabin takes its riders back.
      cableCar.station = journey.destination;
      journey.destination = journey.destination === 0 ? 1 : 0;
      journey.startedAt = state.tick;
      journey.arrivesAt = state.tick + TRAVEL_TICKS;
    }
    return;
  }

  const current = readyToBoard(state, cableCar.station);
  const destination = cableCar.station === 0 ? 1 : 0;
  const passengers = current
    .filter((unit) => unit.owner === current[0]?.owner)
    .slice(0, CABLE_CAR_CAPACITY);
  if (passengers.length === 0) {
    delete cableCar.boardingSince;
    if (readyToBoard(state, destination).length === 0) return;
  } else {
    const approaching =
      passengers.length < CABLE_CAR_CAPACITY &&
      state.entities.some(
        (unit) =>
          unit.owner === passengers[0]!.owner &&
          canRideCableCar(unit) &&
          unit.order.type === "board-cable-car" &&
          unit.order.station === cableCar.station &&
          !passengers.includes(unit),
      );
    if (approaching) {
      // Give the approaching group a short window to board the same cabin.
      cableCar.boardingSince ??= state.tick;
      if (state.tick - cableCar.boardingSince < BOARDING_TICKS) return;
    }
    delete cableCar.boardingSince;
    const boarded = new Set(passengers.map((unit) => unit.id));
    for (const unit of passengers) {
      setOrder(unit, { type: "idle" });
      releasePin(state, unit);
      delete unit.burn;
      // Boarding leaves the field, and its Iron Curtain with it (#810).
      delete unit.ironCurtain;
    }
    state.entities = state.entities.filter((unit) => !boarded.has(unit.id));
  }
  cableCar.journey = {
    destination,
    startedAt: state.tick,
    arrivesAt: state.tick + TRAVEL_TICKS,
    passengers,
  };
}

/** Reject passengers that would be duplicated or resumed with invalid transit state. */
export function restoreCableCar(state: GameState): void {
  const car = state.cableCar;
  if (car === undefined) return;
  const invalid = () => new Error("Invalid cable car in snapshot");
  if (!car || !state.map.cableCar || (car.station !== 0 && car.station !== 1))
    throw invalid();
  if (
    car.boardingSince !== undefined &&
    (!Number.isSafeInteger(car.boardingSince) ||
      car.boardingSince < 0 ||
      car.boardingSince > state.tick ||
      car.journey !== undefined)
  )
    throw invalid();
  const journey = car.journey;
  if (journey === undefined) return;
  if (
    !journey ||
    journey.destination !== (car.station === 0 ? 1 : 0) ||
    !Number.isSafeInteger(journey.startedAt) ||
    journey.startedAt < 0 ||
    journey.startedAt > state.tick ||
    journey.arrivesAt !== journey.startedAt + TRAVEL_TICKS ||
    !Array.isArray(journey.passengers) ||
    journey.passengers.length > CABLE_CAR_CAPACITY
  )
    throw invalid();

  const ids = new Set(state.entities.map((unit) => unit?.id));
  const owner = journey.passengers[0]?.owner;
  for (const entity of journey.passengers) {
    if (
      !entity ||
      !canRideCableCar(entity) ||
      (entity.owner !== 0 && entity.owner !== 1) ||
      entity.owner !== owner ||
      entity.order?.type !== "idle" ||
      !Number.isSafeInteger(entity.id) ||
      entity.id < 1 ||
      entity.id >= state.nextId ||
      ids.has(entity.id)
    )
      throw invalid();
    ids.add(entity.id);
  }
}
