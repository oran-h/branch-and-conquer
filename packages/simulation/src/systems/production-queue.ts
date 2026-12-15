import type { CommandResult, Entity, GameState, UnitKind } from "@bac/shared";
import {
  DEFINITIONS,
  availableInMode,
  isHarvester,
  POPULATION_LIMIT,
  producerSupports,
  QUEUE_LIMIT,
} from "@bac/content";
import { isUnit } from "../buildings/occupancy";
import { queuedUnits } from "../commands/producers";
import { availableCredits } from "../commands/available-credits";
import { hasScout, SCOUT_LIMIT_REASON } from "../commands/scout-production";
import { productionPrice } from "../production-price";
import { countCableCarPassengers } from "./cable-car";
import { countTransportPassengers } from "./passengers";
import { countRepairDepotOccupants } from "./repair-depot";
import { countGarrisonOccupants } from "../garrisons/state";

export const PRODUCTION_CREDIT_REASON = "Not enough credits.";
export const PRODUCTION_CAPACITY_REASON = "Unit capacity reached.";

export function productionCheck(
  state: GameState,
  hq: Entity,
  kind: UnitKind,
  reservePending = true,
): CommandResult {
  if (!availableInMode(kind, state.mode))
    return { ok: false, reason: "This unit is unavailable in Naval Warfare." };
  if (!producerSupports(kind, hq.kind, state.mode))
    return {
      ok: false,
      reason:
        hq.kind === "port"
          ? "A port builds ships only."
          : "Ships are built at a port.",
    };
  const pending = reservePending
    ? state.commands.filter(
        (command) =>
          command.type === "produce" && command.playerId === hq.owner,
      )
    : [];
  if (
    kind === "scout" &&
    (hasScout(state, hq.owner) ||
      pending.some(
        (command) => command.type === "produce" && command.kind === "scout",
      ))
  )
    return { ok: false, reason: SCOUT_LIMIT_REASON };
  const pendingHere = pending.filter(
    (command) => command.type === "produce" && command.headquartersId === hq.id,
  );
  if (hq.queue.length + pendingHere.length >= QUEUE_LIMIT)
    return { ok: false, reason: "Production queue is full." };
  const credits = reservePending
    ? availableCredits(state, hq.owner)
    : state.players[hq.owner].credits;
  // A repeat Harvester adds to the cost of future pending Harvester orders.
  const pendingHarvests = pending.filter(
    (command) => command.type === "produce" && isHarvester(command.kind),
  ).length;
  if (credits < productionPrice(state, hq.owner, kind, pendingHarvests))
    return { ok: false, reason: PRODUCTION_CREDIT_REASON };
  const population = state.entities.filter(
    (entity) => entity.owner === hq.owner && isUnit(entity),
  ).length;
  if (
    population +
      countCableCarPassengers(state, hq.owner) +
      countTransportPassengers(state, hq.owner) +
      countRepairDepotOccupants(state, hq.owner) +
      countGarrisonOccupants(state, hq.owner) +
      queuedUnits(state, hq.owner) +
      pending.length >=
    POPULATION_LIMIT
  )
    return { ok: false, reason: PRODUCTION_CAPACITY_REASON };
  return { ok: true };
}

export function enqueueProduction(
  state: GameState,
  hq: Entity,
  kind: UnitKind,
  reservePending: boolean,
): void {
  if (!productionCheck(state, hq, kind, reservePending).ok) return;
  const { buildTicks } = DEFINITIONS[kind];
  const price = productionPrice(state, hq.owner, kind);
  state.players[hq.owner].credits -= price;
  hq.queue.push({
    id: state.nextProductionId++,
    kind,
    total: buildTicks,
    remaining: buildTicks,
    price,
    started: false,
  });
}
