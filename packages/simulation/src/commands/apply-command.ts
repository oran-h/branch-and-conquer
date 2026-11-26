import { availableInMode } from "@bac/content";
import { orderTargetCheck } from "../target-rules";
import { type Entity, type GameCommand, type GameState } from "@bac/shared";
import {
  canAttack,
  DEFINITIONS,
  POPULATION_LIMIT,
  producerKindOf,
  QUEUE_LIMIT,
} from "@bac/content";
import { escortTarget } from "../entities";
import { producerOf, queuedUnits } from "./producers";
import { setOrder } from "../orders";
import { applyMoveOrders } from "./move-orders";
import { applyPatrol } from "./patrol";
import { applyRally } from "./rally";
import { productionRefund } from "../systems/production";
import { placeMine } from "../systems/mines";
import { digTrench, fillTrench } from "../systems/trenches";

import { scheduleAirstrike } from "../systems/airstrikes";
import { startBaseBlast } from "../systems/base-blast";
import { launchDrone } from "../systems/drones";
import { launchRecon } from "../systems/recon";
import { cancelBuilding, placeBuilding } from "../buildings/construction";
import { isUnit } from "../buildings/occupancy";
import { canTarget } from "../targeting";
import { startRepair } from "../buildings/repair";
import { startResearch } from "../research";
import { startScan } from "../scan";
import { sellEntities } from "./sell";
import { startUnitUpgrades } from "./unit-upgrade";
import { buildTunnel } from "../tunnels/construction";
import { orderTunnelEntry } from "../tunnels/transit";
import { sameBattlefield } from "../layers";
import { protectedTunnel } from "../tunnels/protection";
import { applyReturnCargo } from "./return-cargo";
import { rallyCry } from "../systems/rally-cry";
import { unitLimitReached } from "./unit-limit";
import { applyRearm } from "./rearm";
import { applyBoard, applyUnload } from "./transport";
import { countTransportPassengers } from "../systems/passengers";
import { applyCamouflage } from "../systems/camouflage";
import { productionPrice } from "../production-price";
import {
  applyCableCarBoarding,
  countCableCarPassengers,
} from "../systems/cable-car";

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
  if (command.type === "fill-trench") return fillTrench(state, command);
  if (command.type === "airstrike") return scheduleAirstrike(state, command);
  if (command.type === "rally-cry")
    return rallyCry(state, command.playerId, command.commanderId);
  if (command.type === "launch-drone") return launchDrone(state, command);
  if (command.type === "launch-recon") return launchRecon(state, command);
  if (command.type === "research") return startResearch(state, command);
  if (command.type === "scan") return startScan(state, command);
  if (command.type === "base-blast") return startBaseBlast(state, command);
  if (command.type === "set-rally") return applyRally(state, command);
  if (command.type === "build") return placeBuilding(state, command);
  if (command.type === "cancel-build") return cancelBuilding(state, command);
  if (command.type === "repair") return startRepair(state, command);
  if (command.type === "sell") return sellEntities(state, command);
  if (command.type === "upgrade-unit") return startUnitUpgrades(state, command);
  if (command.type === "camouflage")
    return applyCamouflage(state, command.playerId, command.entityIds);
  if (command.type === "board-cable-car")
    return applyCableCarBoarding(state, command);
  if (command.type === "board") return applyBoard(state, command);
  if (command.type === "unload") return applyUnload(state, command);
  if (command.type === "rearm")
    return applyRearm(state, command.playerId, command.entityIds);
  if (command.type === "return-cargo")
    return applyReturnCargo(state, command.playerId, command.harvesterId);
  if (command.type === "produce" || command.type === "cancel") {
    // A headquarters or a port (the field keeps its old name for saved games).
    const hq = producerOf(state, command.playerId, command.headquartersId);
    if (!hq) return;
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
    if (!availableInMode(command.kind, state.mode)) return;
    const def = DEFINITIONS[command.kind];
    if (producerKindOf(command.kind) !== hq.kind) return;
    const population = state.entities.filter(
      (e) => e.owner === command.playerId && isUnit(e),
    ).length;
    // Priced now, after any unit died or finished since it was submitted.
    const price = productionPrice(state, command.playerId, command.kind);
    if (
      state.players[command.playerId].credits < price ||
      hq.queue.length >= QUEUE_LIMIT ||
      unitLimitReached(state, command.playerId, command.kind, false) ||
      population +
        countCableCarPassengers(state, command.playerId) +
        countTransportPassengers(state, command.playerId) +
        queuedUnits(state, command.playerId) >=
        POPULATION_LIMIT
    )
      return;
    state.players[command.playerId].credits -= price;
    hq.queue.push({
      id: state.nextProductionId++,
      kind: command.kind,
      total: def.buildTicks,
      remaining: def.buildTicks,
      price,
      started: false,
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
      (e): e is Entity =>
        !!e && !e.tunnel && e.owner === command.playerId && isUnit(e),
    );
  // A new order is the player's decision: forget the last attacker, so a
  // unit that was told to stop or to retreat does not turn back to chase it.
  for (const entity of entities) {
    entity.lastAttackerId = null;
    entity.lastAttackedTick = -1;
  }
  if (command.type === "move" || command.type === "attack-move")
    return applyMoveOrders(state, command, entities);
  if (command.type === "patrol")
    return applyPatrol(state, entities, command.destination);
  for (const entity of entities) {
    switch (command.type) {
      case "stop":
        setOrder(entity, { type: "idle" });
        // A UAV sent home early (#589) also idles on the way, so the system
        // cannot tell Stop from the return's own idle. Stop is the player's
        // word to cancel it, while the empty-load return and a rearm that
        // has begun are not the player's to cancel.
        if (
          entity.uav?.returning &&
          entity.uav.rearmUntil === null &&
          entity.uav.munitions > 0
        )
          entity.uav.returning = false;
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
