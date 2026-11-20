import type { CommandResult, Entity, GameState, UnitKind } from "@bac/shared";
import { DEFINITIONS, POPULATION_LIMIT, QUEUE_LIMIT } from "@bac/content";
import { isUnit } from "../buildings/occupancy";
import { availableCredits } from "../commands/available-credits";

export const PRODUCTION_CREDIT_REASON = "Not enough credits.";
export const PRODUCTION_CAPACITY_REASON = "Unit capacity reached.";

export function productionCheck(
  state: GameState,
  hq: Entity,
  kind: UnitKind,
  reservePending = true,
): CommandResult {
  const pending = reservePending
    ? state.commands.filter(
        (command) =>
          command.type === "produce" && command.playerId === hq.owner,
      ).length
    : 0;
  const queued = hq.queue.length + pending;
  if (queued >= QUEUE_LIMIT)
    return { ok: false, reason: "Production queue is full." };
  const credits = reservePending
    ? availableCredits(state, hq.owner)
    : state.players[hq.owner].credits;
  if (credits < DEFINITIONS[kind].cost)
    return { ok: false, reason: PRODUCTION_CREDIT_REASON };
  const population = state.entities.filter(
    (entity) => entity.owner === hq.owner && isUnit(entity),
  ).length;
  if (population + queued >= POPULATION_LIMIT)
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
  const { cost, buildTicks } = DEFINITIONS[kind];
  state.players[hq.owner].credits -= cost;
  hq.queue.push({
    id: state.nextProductionId++,
    kind,
    total: buildTicks,
    remaining: buildTicks,
  });
}
