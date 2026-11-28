import { TICKS_PER_SECOND, type Entity, type GameState } from "@bac/shared";
import {
  DEFINITIONS,
  POPULATION_LIMIT,
  domainOf,
  tileCenter,
} from "@bac/content";
import { isGroundUnit, isUnit, tileOf } from "../buildings/occupancy";
import { pendingProduction, queuedUnits } from "../commands/producers";
import { spawnEntity } from "../entities";
import { event } from "../events";
import { countGarrisonOccupants } from "../garrisons/state";
import { distance } from "../geometry";
import { canStand } from "../pathfinding";
import { countCableCarPassengers } from "./cable-car";
import { countTransportPassengers } from "./passengers";

export const REINFORCEMENT_INTERVAL_TICKS = 25 * TICKS_PER_SECOND;

function exitPosition(state: GameState, outpost: Entity) {
  const { tileX, tileY } = tileOf(outpost);
  const facing = outpost.owner === 0 ? 1 : -1;
  const offsets = [
    [1, 0],
    [0, -1],
    [0, 1],
    [-1, 0],
    [1, -1],
    [1, 1],
    [-1, -1],
    [-1, 1],
  ] as const;
  for (const [dx, dy] of offsets) {
    const x = tileX + dx * facing;
    const y = tileY + dy * facing;
    if (!canStand(state, "ground", x, y)) continue;
    const position = tileCenter(x, y);
    if (
      !state.entities.some(
        (entity) =>
          entity.health > 0 &&
          isGroundUnit(entity) &&
          domainOf(entity.kind) === "ground" &&
          distance(entity, position) <
            DEFINITIONS[entity.kind].radius + DEFINITIONS.soldier.radius,
      )
    )
      return position;
  }
}

function readyReinforcement(state: GameState, outpost: Entity) {
  const owner = outpost.owner;
  const population = state.entities.filter(
    (entity) => entity.owner === owner && entity.health > 0 && isUnit(entity),
  ).length;
  if (
    population +
      queuedUnits(state, owner) +
      pendingProduction(state, owner).length +
      countCableCarPassengers(state, owner) +
      countTransportPassengers(state, owner) +
      countGarrisonOccupants(state, owner) >=
    POPULATION_LIMIT
  )
    return { status: "unit-cap" } as const;
  const position = exitPosition(state, outpost);
  return position
    ? ({ status: "ready", position } as const)
    : ({ status: "blocked-exit" } as const);
}

export function reinforcementStatus(state: GameState, outpost: Entity) {
  const remaining =
    outpost.reinforcementRemaining ?? REINFORCEMENT_INTERVAL_TICKS;
  return remaining > 0
    ? ({ status: "counting", remaining } as const)
    : readyReinforcement(state, outpost);
}

/** A zero countdown holds one ready Sentinel. Reset only after delivery. */
export function resolveReinforcements(state: GameState): void {
  for (const outpost of state.entities) {
    if (
      outpost.kind !== "reinforcement-outpost" ||
      outpost.health <= 0 ||
      outpost.construction > 0
    )
      continue;
    outpost.reinforcementRemaining =
      outpost.reinforcementRemaining === undefined
        ? REINFORCEMENT_INTERVAL_TICKS
        : Math.max(0, outpost.reinforcementRemaining - 1);
    const result = reinforcementStatus(state, outpost);
    if (result.status !== "ready") continue;
    const unit = spawnEntity(state, "soldier", outpost.owner, result.position);
    state.players[outpost.owner].produced++;
    event(state, "produced", unit, unit);
    outpost.reinforcementRemaining = REINFORCEMENT_INTERVAL_TICKS;
  }
}
