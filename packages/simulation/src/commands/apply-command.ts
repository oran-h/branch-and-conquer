import { orderTargetCheck } from "../target-rules";
import { type Entity, type GameCommand, type GameState } from "@bac/shared";
import {
  availableInMode,
  canAttack,
  DEFINITIONS,
  producerKindOf,
} from "@bac/content";
import { escortTarget } from "../entities";
import { producerOf } from "./producers";
import { setOrder } from "../orders";
import { applyMoveOrders } from "./move-orders";
import { applyPatrol } from "./patrol";
import { applyRally } from "./rally";
import { enqueueProduction } from "../systems/production-queue";
import { productionRefund } from "../systems/production";
import { placeMine } from "../systems/mines";
import { digTrench } from "../systems/trenches";

import { scheduleAirstrike } from "../systems/airstrikes";
import { startBaseBlast } from "../systems/base-blast";
import { launchDrone } from "../systems/drones";
import { cancelBuilding, placeBuilding } from "../buildings/construction";
import { isUnit } from "../buildings/occupancy";
import { canTarget } from "../targeting";
import { startRepair } from "../buildings/repair";
import { startResearch } from "../research";
import { sellEntities } from "./sell";
import { buildTunnel } from "../tunnels/construction";
import { orderTunnelEntry } from "../tunnels/transit";
import { sameBattlefield } from "../layers";
import { protectedTunnel } from "../tunnels/protection";
import { applyReturnCargo } from "./return-cargo";
import { applyCableCarBoarding } from "../systems/cable-car";

export function applyCommand(state: GameState, command: GameCommand): void {
  if (command.type === "build-tunnel")
    return buildTunnel(state, command.playerId, command.start, command.end);
  if (command.type === "enter-tunnel")
    return orderTunnelEntry(
      state,
      command.playerId,
      command.entityIds,
      command.entranceId,
    );
  if (command.type === "place-mine")
    return placeMine(state, command.playerId, command.sentinelId);
  if (command.type === "dig-trench") return digTrench(state, command);
  if (command.type === "airstrike") return scheduleAirstrike(state, command);
  if (command.type === "launch-drone") return launchDrone(state, command);
  if (command.type === "research") return startResearch(state, command);
  if (command.type === "base-blast") return startBaseBlast(state, command);
  if (command.type === "set-rally") return applyRally(state, command);
  if (command.type === "build") return placeBuilding(state, command);
  if (command.type === "cancel-build") return cancelBuilding(state, command);
  if (command.type === "repair") return startRepair(state, command);
  if (command.type === "sell") return sellEntities(state, command);
  if (command.type === "board-cable-car")
    return applyCableCarBoarding(state, command);
  if (command.type === "return-cargo")
    return applyReturnCargo(state, command.playerId, command.harvesterId);
  if (
    command.type === "produce" ||
    command.type === "cancel" ||
    command.type === "set-repeat"
  ) {
    // A headquarters or a port (the field keeps its old name for saved games).
    const hq = producerOf(state, command.playerId, command.headquartersId);
    if (!hq) return;
    if (command.type === "set-repeat") {
      if (hq.kind !== "headquarters") return;
      if (
        command.kind !== null &&
        (producerKindOf(command.kind) !== hq.kind ||
          !availableInMode(command.kind, state.mode))
      )
        return;
      if (command.kind === null) delete hq.repeat;
      else hq.repeat = command.kind;
      return;
    }
    if (command.type === "cancel") {
      const index =
        command.productionId === undefined
          ? hq.queue.length - 1
          : hq.queue.findIndex((item) => item.id === command.productionId);
      if (index < 0) return;
      delete hq.repeat;
      const [item] = hq.queue.splice(index, 1);
      state.players[command.playerId].credits += productionRefund(item!);
      return;
    }
    enqueueProduction(state, hq, command.kind, false);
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
      (e): e is Entity =>
        !!e && !e.tunnel && e.owner === command.playerId && isUnit(e),
    );
  if (command.type === "move" || command.type === "attack-move")
    return applyMoveOrders(state, command, entities);
  if (command.type === "patrol")
    return applyPatrol(state, entities, command.destination);
  for (const entity of entities) {
    switch (command.type) {
      case "stop":
        setOrder(entity, { type: "idle" });
        break;
      case "attack": {
        const target = state.entities.find((e) => e.id === command.targetId);
        // The layer rule (#131) and a restricted weapon's target rule both
        // have to allow the target.
        if (
          canAttack(entity.kind) &&
          (!target ||
            (sameBattlefield(entity, target) &&
              !protectedTunnel(state, target) &&
              canTarget(entity, target) &&
              orderTargetCheck(entity.kind, target.kind).ok))
        )
          setOrder(entity, { type: "attack", targetId: command.targetId });
        break;
      }
      case "escort":
        setOrder(entity, { type: "escort", targetId: command.targetId });
        break;
      case "harvest":
        if (DEFINITIONS[entity.kind].behavior === "harvest")
          setOrder(entity, { type: "harvest", depositId: command.depositId });
        break;
      case "clear-obstacle":
        if (DEFINITIONS[entity.kind].behavior === "clear")
          setOrder(entity, {
            type: "clear",
            tileX: command.tileX,
            tileY: command.tileY,
          });
        break;
    }
  }
}
