import { launchFreezeShot } from "../systems/freeze-shot";
import { applyAmbush } from "../systems/ambush";
import { applySandboxSettings, sandboxBlocksRedCommand } from "../sandbox";
import { availableInMode } from "@bac/content";
import { applyGarrisonEntry, exitGarrison } from "../garrisons/entry";
import { applyGarrisonAttack } from "../garrisons/combat";
import { countGarrisonOccupants } from "../garrisons/state";
import { orderTargetCheck } from "../target-rules";
import { type Entity, type GameCommand, type GameState } from "@bac/shared";
import {
  canMove,
  canAttack,
  DEFINITIONS,
  POPULATION_LIMIT,
  producerSupports,
  QUEUE_LIMIT,
} from "@bac/content";
import { canHoldPosition, escortTarget } from "../entities";
import { producerOf, queuedUnits } from "./producers";
import { hasScout } from "./scout-production";
import { setOrder } from "../orders";
import { applyMoveOrders } from "./move-orders";
import { applyPatrol } from "./patrol";
import { applyScatter } from "../systems/scatter";
import { applyClearRally, applyRally } from "./rally";
import { productionRefund } from "../systems/production";
import { placeMine } from "../systems/mines";
import { applyStim } from "../systems/combat-stim";
import { digTrench, fillTrench } from "../systems/trenches";

import { scheduleAirstrike } from "../systems/airstrikes";
import { scheduleStorm } from "../systems/storms";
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
import { applyRearm } from "./rearm";
import { applyBoard, applyUnload } from "./transport";
import { applyEnterRepairDepot } from "./repair-depot";
import { countTransportPassengers } from "../systems/passengers";
import { countRepairDepotOccupants } from "../systems/repair-depot";
import { applyCamouflage } from "../systems/camouflage";
import { productionPrice } from "../production-price";
import {
  applyCableCarBoarding,
  countCableCarPassengers,
} from "../systems/cable-car";

import { applyCapture } from "../systems/engineering";
import { applyInfiltrate } from "../systems/infiltration";
import { laySmokeScreen } from "../systems/smoke";
import { castIronCurtain } from "../systems/iron-curtain";

export function applyCommand(state: GameState, command: GameCommand): void {
  // A red order due on the tick blue stopped the Sandbox opponent (#725).
  if (sandboxBlocksRedCommand(state, command)) return;
  if (command.type === "sandbox-settings")
    return applySandboxSettings(state, command);
  if (command.type === "set-ambush" || command.type === "cancel-ambush")
    return applyAmbush(state, command);
  if (command.type === "freeze-shot") return launchFreezeShot(state, command);
  if (command.type === "capture") return applyCapture(state, command);
  if (command.type === "infiltrate") return applyInfiltrate(state, command);
  if (command.type === "smoke-screen") return laySmokeScreen(state, command);
  if (command.type === "iron-curtain") return castIronCurtain(state, command);
  if (command.type === "enter-garrison")
    return applyGarrisonEntry(state, command);
  if (command.type === "attack-garrison")
    return applyGarrisonAttack(state, command);
  if (command.type === "exit-garrison")
    return exitGarrison(state, command.playerId, command.garrisonId);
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
  if (command.type === "combat-stim")
    return applyStim(state, command.playerId, command.entityIds);
  if (command.type === "dig-trench") return digTrench(state, command);
  if (command.type === "fill-trench") return fillTrench(state, command);
  if (command.type === "airstrike" || command.type === "scattered-airstrike")
    return scheduleAirstrike(state, command);
  if (command.type === "storm-strike") return scheduleStorm(state, command);
  if (command.type === "launch-drone") return launchDrone(state, command);
  if (command.type === "launch-recon") return launchRecon(state, command);
  if (command.type === "research") return startResearch(state, command);
  if (command.type === "scan") return startScan(state, command);
  if (command.type === "base-blast") return startBaseBlast(state, command);
  if (command.type === "set-rally") return applyRally(state, command);
  if (command.type === "clear-rally") return applyClearRally(state, command);
  if (command.type === "build") return placeBuilding(state, command);
  if (command.type === "cancel-build") return cancelBuilding(state, command);
  if (command.type === "repair") return startRepair(state, command);
  if (command.type === "sniper-priority") {
    const tower = state.entities.find(
      (e) =>
        e.id === command.buildingId &&
        e.owner === command.playerId &&
        e.kind === "sniper-tower" &&
        e.health > 0,
    );
    if (tower) tower.sniperTargetPriority = command.priority;
    return;
  }
  if (command.type === "sell") return sellEntities(state, command);
  if (command.type === "upgrade-unit") return startUnitUpgrades(state, command);
  if (command.type === "camouflage")
    return applyCamouflage(state, command.playerId, command.entityIds);
  if (command.type === "board-cable-car")
    return applyCableCarBoarding(state, command);
  if (command.type === "board") return applyBoard(state, command);
  if (command.type === "enter-repair-depot")
    return applyEnterRepairDepot(state, command);
  if (command.type === "unload") return applyUnload(state, command);
  if (command.type === "rearm")
    return applyRearm(state, command.playerId, command.entityIds);
  if (command.type === "return-cargo")
    return applyReturnCargo(state, command.playerId, command.harvesterId);
  if (
    command.type === "produce" ||
    command.type === "cancel" ||
    command.type === "reorder-production"
  ) {
    // Production belongs to a headquarters or a port.
    const hq = producerOf(state, command.playerId, command.headquartersId);
    if (!hq) return;

    if (command.type === "reorder-production") {
      // Reordering currently applies only to headquarters production.
      if (hq.kind !== "headquarters") return;

      const index = hq.queue.findIndex(
        (item) => item.id === command.productionId,
      );
      const adjacent = hq.queue.findIndex(
        (item) => item.id === command.adjacentId,
      );

      // Recheck adjacency at execution time to reject stale commands.
      if (
        index < 1 ||
        adjacent < 1 ||
        !(
          (command.direction === "up" && adjacent === index - 1) ||
          (command.direction === "down" && adjacent === index + 1)
        )
      )
        return;

      [hq.queue[index], hq.queue[adjacent]] = [
        hq.queue[adjacent]!,
        hq.queue[index]!,
      ];
      return;
    }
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
    if (command.kind === "scout" && hasScout(state, command.playerId)) return;
    const def = DEFINITIONS[command.kind];
    if (!producerSupports(command.kind, hq.kind, state.mode)) return;
    const population = state.entities.filter(
      (e) => e.owner === command.playerId && isUnit(e),
    ).length;
    // Priced now, after any unit died or finished since it was submitted.
    const price = productionPrice(state, command.playerId, command.kind);
    if (
      state.players[command.playerId].credits < price ||
      hq.queue.length >= QUEUE_LIMIT ||
      population +
        countCableCarPassengers(state, command.playerId) +
        countTransportPassengers(state, command.playerId) +
        countRepairDepotOccupants(state, command.playerId) +
        countGarrisonOccupants(state, command.playerId) +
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
        !!e && !e.tunnel && e.owner === command.playerId && canMove(e.kind),
    );
  // Scatter decides per unit: ineligible units in a mixed selection keep
  // their orders and their attacker memory untouched (#756).
  if (command.type === "scatter") return applyScatter(state, entities);
  // A new order is the player's decision: forget the last attacker, so a
  // unit that was told to stop or to retreat does not turn back to chase it.
  // For hold-position, only combat units are affected; non-combat units keep
  // their existing orders and state untouched.
  for (const entity of entities) {
    if (command.type === "hold-position" && !canHoldPosition(entity)) continue;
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
      case "hold-position":
        if (canHoldPosition(entity))
          setOrder(entity, { type: "hold-position" });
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
      case "build-pontoon":
        if (DEFINITIONS[entity.kind].behavior === "bridge")
          setOrder(entity, {
            type: "build-pontoon",
            tileX: command.tileX,
            tileY: command.tileY,
          });
        break;
    }
  }
}
