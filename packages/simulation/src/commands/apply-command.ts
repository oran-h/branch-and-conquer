import { type Entity, type GameCommand, type GameState } from "@bac/shared";
import {
  canAttack,
  DEFINITIONS,
  POPULATION_LIMIT,
  QUEUE_LIMIT,
} from "@bac/content";
import { escortTarget, headquarters } from "../entities";
import { setOrder } from "../orders";
import { applyMoveOrders } from "./move-orders";
import { applyRally } from "./rally";
import { productionRefund } from "../systems/production";
import { placeMine } from "../systems/mines";

import { scheduleAirstrike } from "../systems/airstrikes";
import { cancelBuilding, placeBuilding } from "../buildings/construction";
import { isUnit } from "../buildings/occupancy";
import { startRepair } from "../buildings/repair";
import { startResearch } from "../research";
import { sellEntities } from "./sell";
import { applyReturnCargo } from "./return-cargo";
import { rallyCry } from "../systems/rally-cry";
import { unitLimitReached } from "./unit-limit";

export function applyCommand(state: GameState, command: GameCommand): void {
  if (command.type === "place-mine")
    return placeMine(state, command.playerId, command.sentinelId);
  if (command.type === "airstrike") return scheduleAirstrike(state, command);
  if (command.type === "rally-cry")
    return rallyCry(state, command.playerId, command.commanderId);
  if (command.type === "research") return startResearch(state, command);
  if (command.type === "set-rally") return applyRally(state, command);
  if (command.type === "build") return placeBuilding(state, command);
  if (command.type === "cancel-build") return cancelBuilding(state, command);
  if (command.type === "repair") return startRepair(state, command);
  if (command.type === "sell") return sellEntities(state, command);
  if (command.type === "return-cargo")
    return applyReturnCargo(state, command.playerId, command.harvesterId);
  if (command.type === "produce" || command.type === "cancel") {
    const hq = headquarters(state, command.playerId);
    if (!hq || hq.id !== command.headquartersId) return;
    if (command.type === "cancel") {
      const index =
        command.productionId === undefined
          ? hq.queue.length - 1
          : hq.queue.findIndex((item) => item.id === command.productionId);
      if (index < 0) return;
      const [item] = hq.queue.splice(index, 1);
      state.players[command.playerId].credits += productionRefund(item!);
      return;
    }
    const def = DEFINITIONS[command.kind];
    const population = state.entities.filter(
      (e) => e.owner === command.playerId && isUnit(e),
    ).length;
    if (
      state.players[command.playerId].credits < def.cost ||
      hq.queue.length >= QUEUE_LIMIT ||
      unitLimitReached(state, command.playerId, command.kind, false) ||
      population + hq.queue.length >= POPULATION_LIMIT
    )
      return;
    state.players[command.playerId].credits -= def.cost;
    hq.queue.push({
      id: state.nextProductionId++,
      kind: command.kind,
      total: def.buildTicks,
      remaining: def.buildTicks,
    });
    return;
  }
  if (
    command.type === "escort" &&
    !escortTarget(state, command.playerId, command.targetId)
  )
    return;
  const entities = [...new Set(command.entityIds)]
    .map((id) => state.entities.find((e) => e.id === id))
    .filter(
      (e): e is Entity => !!e && e.owner === command.playerId && isUnit(e),
    );
  if (command.type === "move" || command.type === "attack-move")
    return applyMoveOrders(state, command, entities);
  for (const entity of entities) {
    switch (command.type) {
      case "stop":
        setOrder(entity, { type: "idle" });
        break;
      case "attack":
        if (canAttack(entity.kind))
          setOrder(entity, { type: "attack", targetId: command.targetId });
        break;
      case "escort":
        setOrder(entity, { type: "escort", targetId: command.targetId });
        break;
      case "harvest":
        if (DEFINITIONS[entity.kind].behavior === "harvest")
          setOrder(entity, { type: "harvest", depositId: command.depositId });
        break;
    }
  }
}
