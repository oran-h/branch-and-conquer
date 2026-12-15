import { freezeShotCheck } from "../systems/freeze-shot";
import { ambushCheck } from "../systems/ambush";
import { canScatter } from "../systems/scatter";
import { availableInMode, SCATTERED_AIRSTRIKE_COST } from "@bac/content";
import {
  validateGarrisonEntry,
  validateGarrisonExit,
} from "../garrisons/entry";
import { validateGarrisonAttack } from "../garrisons/combat";
import { countGarrisonOccupants } from "../garrisons/state";
import { validateStim } from "../systems/combat-stim";
import { orderTargetCheck } from "../target-rules";
import {
  TILE,
  type CommandResult,
  isSniperTargetPriority,
  type GameCommand,
  type GameState,
  type Point,
} from "@bac/shared";
import {
  DEFINITIONS,
  canAttack,
  POPULATION_LIMIT,
  QUEUE_LIMIT,
  isDroneTarget,
  isHarvester,
  isUnitKind,
  canMove,
  producerSupports,
} from "@bac/content";
import { validateClearRally, validateRally } from "./rally";
import { isProducer, queuedUnits } from "./producers";
import { hasScout, SCOUT_LIMIT_REASON } from "./scout-production";
import { availableCredits } from "./available-credits";
import { productionPrice } from "../production-price";
import { validateMine } from "../systems/mines";
import { validateTrench, validateFillTrench } from "../systems/trenches";
import {
  airstrikeAvailability,
  validScatteredTargets,
  validStrikeTile,
} from "../systems/airstrikes";
import { baseBlastAvailability } from "../systems/base-blast";
import { droneAvailability, droneTargetExplored } from "../systems/drones";
import { reconAvailability, validRoute } from "../systems/recon";
import { canHoldPosition, escortTarget } from "../entities";
import { LABORATORY_COMMANDS } from "../laboratory";
import { sandboxBlocksRedCommand, validateSandboxSettings } from "../sandbox";
import { validateCapture } from "../systems/engineering";
import { validateInfiltrate } from "../systems/infiltration";
import { validateSmokeScreen } from "../systems/smoke";
import { validateIronCurtain } from "../systems/iron-curtain";
import { placementCheck } from "../buildings/placement";
import { validateCancelBuild } from "../buildings/construction";
import { isUnit } from "../buildings/occupancy";
import { canTarget, targetLayerRefusal } from "../targeting";
import { repairCheck } from "../buildings/repair";
import { canObserve, pointExplored } from "../observation";
import { researchCheck } from "../research";
import { scanCheck } from "../scan";
import { validateSell } from "./sell";
import { validateUnitUpgrade } from "./unit-upgrade";
import { tunnelQuote } from "../tunnels/construction";
import { validateTunnelEntry } from "../tunnels/transit";
import { sameBattlefield } from "../layers";
import { protectedTunnel } from "../tunnels/protection";
import { validatePatrol } from "./patrol";
import { validateReturnCargo } from "./return-cargo";
import { validateStorm } from "../systems/storms";
import { validateRearm } from "./rearm";
import { validateBoard, validateUnload } from "./transport";
import { validateEnterRepairDepot } from "./repair-depot";
import { countTransportPassengers } from "../systems/passengers";
import { countRepairDepotOccupants } from "../systems/repair-depot";
import { validateCamouflage } from "../systems/camouflage";
import { depositKnownOpenTo } from "../systems/territory";
import {
  countCableCarPassengers,
  validateCableCarBoarding,
} from "../systems/cable-car";
import { validateClearObstacle } from "../systems/clearing";
import { validateBuildPontoon } from "../systems/pontoons";

export function validateCommand(
  state: GameState,
  input: unknown,
): CommandResult {
  if (state.outcome !== "playing")
    return { ok: false, reason: "The match has ended." };
  if (!input || typeof input !== "object")
    return { ok: false, reason: "Invalid command." };
  const c = input as Record<string, unknown>;
  const fields: Record<string, string[]> = {
    "build-tunnel": ["start", "end"],
    "enter-tunnel": ["entityIds", "entranceId"],
    "set-ambush": ["entityIds", "center"],
    "cancel-ambush": ["entityIds"],
    produce: ["headquartersId", "kind"],
    "place-mine": ["sentinelId"],
    "combat-stim": ["entityIds"],
    "dig-trench": ["sentinelId", "tileX", "tileY"],
    "fill-trench": ["sentinelId", "tileX", "tileY"],
    "scattered-airstrike": ["headquartersId", "targets"],
    airstrike: ["headquartersId", "tileX", "tileY"],
    "smoke-screen": ["headquartersId", "tileX", "tileY"],
    "iron-curtain": ["headquartersId", "tileX", "tileY"],
    "storm-strike": ["beaconId", "tileX", "tileY"],
    "launch-drone": ["headquartersId", "tileX", "tileY"],
    "launch-recon": ["headquartersId", "route"],
    research: ["headquartersId", "upgrade"],
    scan: ["headquartersId"],
    "base-blast": ["headquartersId"],
    cancel: ["headquartersId", "productionId"],
    "reorder-production": [
      "headquartersId",
      "productionId",
      "adjacentId",
      "direction",
    ],
    build: ["buildingKind", "tileX", "tileY"],
    "cancel-build": ["buildingId"],
    "sniper-priority": ["buildingId", "priority"],
    repair: ["buildingId"],
    "set-rally": ["headquartersId", "destination", "category"],
    "clear-rally": ["headquartersId", "category"],
    move: ["entityIds", "destination", "lineEnd", "queued"],
    "attack-move": ["entityIds", "destination", "lineEnd", "queued"],
    patrol: ["entityIds", "destination"],
    attack: ["entityIds", "targetId"],
    "freeze-shot": ["trooperId", "targetId"],
    escort: ["entityIds", "targetId"],
    harvest: ["entityIds", "depositId"],
    "clear-obstacle": ["entityIds", "tileX", "tileY"],
    "build-pontoon": ["entityIds", "tileX", "tileY"],
    "return-cargo": ["harvesterId"],
    board: ["entityIds", "transportId"],
    "enter-repair-depot": ["entityIds", "depotId"],
    "enter-garrison": ["entityIds", "garrisonId"],
    capture: ["entityIds", "buildingId"],
    infiltrate: ["entityIds", "refineryId"],
    "attack-garrison": ["entityIds", "garrisonId"],
    "exit-garrison": ["garrisonId"],
    unload: ["entityIds"],
    rearm: ["entityIds"],
    stop: ["entityIds"],
    "hold-position": ["entityIds"],
    scatter: ["entityIds"],
    sell: ["entityIds"],
    "upgrade-unit": ["upgrade", "entityIds"],
    camouflage: ["entityIds"],
    "board-cable-car": ["entityIds", "station"],
    "sandbox-settings": ["opponent", "unlimitedCredits", "revealMap"],
  };
  const requiredFields: Record<string, string[]> = {
    move: ["entityIds", "destination"],
    "attack-move": ["entityIds", "destination"],
  };
  if (
    typeof c.type !== "string" ||
    !Object.hasOwn(fields, c.type) ||
    Object.keys(c).some(
      (key) =>
        !["type", "playerId", "tick", ...fields[c.type as string]!].includes(
          key,
        ),
    ) ||
    (requiredFields[c.type] ?? []).some((key) => !Object.hasOwn(c, key))
  ) {
    return { ok: false, reason: "Unknown command or unexpected fields." };
  }
  if (
    (c.playerId !== 0 && c.playerId !== 1) ||
    !Number.isSafeInteger(c.tick) ||
    (c.tick as number) < state.tick ||
    (c.tick as number) > state.tick + 1200
  )
    return { ok: false, reason: "Invalid player or command tick." };
  if (state.commands.length >= 512)
    return { ok: false, reason: "Command queue is full." };
  if (sandboxBlocksRedCommand(state, c))
    return {
      ok: false,
      reason: "Red plans nothing while the Sandbox opponent is Off or Passive.",
    };
  if (
    state.mode === "laboratory" &&
    !LABORATORY_COMMANDS.has(c.type as GameCommand["type"])
  )
    return {
      ok: false,
      reason: "The combat laboratory only takes movement and attack orders.",
    };
  if (c.type === "sandbox-settings") return validateSandboxSettings(state, c);
  if (c.type === "freeze-shot")
    return freezeShotCheck(state, c.playerId, c.trooperId, c.targetId);
  if (c.type === "capture")
    return validateCapture(state, c.playerId, c.entityIds, c.buildingId);
  if (c.type === "infiltrate")
    return validateInfiltrate(state, c.playerId, c.entityIds, c.refineryId);
  if (c.type === "enter-garrison")
    return validateGarrisonEntry(state, c.playerId, c.entityIds, c.garrisonId);
  if (c.type === "attack-garrison")
    return validateGarrisonAttack(state, c.playerId, c.entityIds, c.garrisonId);
  if (c.type === "exit-garrison")
    return validateGarrisonExit(state, c.playerId, c.garrisonId);
  if (c.type === "set-ambush" || c.type === "cancel-ambush")
    return ambushCheck(
      state,
      c.playerId,
      c.entityIds,
      c.type === "set-ambush" ? c.center : undefined,
      c.type === "cancel-ambush",
    );
  if (c.type === "build-tunnel")
    return tunnelQuote(state, c.playerId, c.start, c.end);
  if (c.type === "enter-tunnel")
    return validateTunnelEntry(state, c.playerId, c.entityIds, c.entranceId);
  if (c.type === "scattered-airstrike") {
    if (!validScatteredTargets(state, c.targets))
      return {
        ok: false,
        reason: "Choose three distinct tiles within a 7×7 area.",
      };
    return airstrikeAvailability(
      state,
      c.playerId,
      c.headquartersId,
      true,
      SCATTERED_AIRSTRIKE_COST,
    );
  }
  if (c.type === "smoke-screen")
    return validateSmokeScreen(
      state,
      c.playerId,
      c.headquartersId,
      c.tileX,
      c.tileY,
    );
  if (c.type === "iron-curtain")
    return validateIronCurtain(
      state,
      c.playerId,
      c.headquartersId,
      c.tileX,
      c.tileY,
    );
  if (c.type === "airstrike") {
    if (!validStrikeTile(state, c.tileX, c.tileY))
      return { ok: false, reason: "Choose a tile inside the battlefield." };
    return airstrikeAvailability(state, c.playerId, c.headquartersId);
  }
  if (c.type === "storm-strike")
    return validateStorm(state, c.playerId, c.beaconId, c.tileX, c.tileY);
  if (c.type === "launch-recon") {
    if (!validRoute(state, c.route))
      return {
        ok: false,
        reason: "Choose two to four waypoints inside the battlefield.",
      };
    return reconAvailability(state, c.playerId, c.headquartersId);
  }
  if (c.type === "launch-drone") {
    if (!validStrikeTile(state, c.tileX, c.tileY))
      return { ok: false, reason: "Choose a tile inside the battlefield." };
    // validStrikeTile has confirmed both are integers on the battlefield.
    if (
      !droneTargetExplored(
        state,
        c.playerId,
        c.tileX as number,
        c.tileY as number,
      )
    )
      return { ok: false, reason: "Choose ground you have explored." };
    return droneAvailability(state, c.playerId, c.headquartersId);
  }
  if (c.type === "research")
    return researchCheck(state, c.playerId, c.headquartersId, c.upgrade);
  if (c.type === "scan") return scanCheck(state, c.playerId, c.headquartersId);
  if (c.type === "base-blast")
    return baseBlastAvailability(state, c.playerId, c.headquartersId);
  if (c.type === "set-rally") return validateRally(state, c);
  if (c.type === "clear-rally") return validateClearRally(state, c);
  if (c.type === "build")
    return placementCheck(state, c.playerId, c.buildingKind, c.tileX, c.tileY);
  if (c.type === "cancel-build")
    return validateCancelBuild(state, c.playerId, c.buildingId);
  if (c.type === "repair") return repairCheck(state, c.playerId, c.buildingId);
  if (c.type === "place-mine")
    return validateMine(state, c.playerId, c.sentinelId);
  if (c.type === "sniper-priority") {
    const tower = state.entities.find((e) => e.id === c.buildingId);
    if (
      !tower ||
      tower.kind !== "sniper-tower" ||
      tower.owner !== c.playerId ||
      tower.health <= 0
    )
      return { ok: false, reason: "Select your Sniper Tower." };
    return isSniperTargetPriority(c.priority)
      ? { ok: true }
      : { ok: false, reason: "Invalid Sniper Tower target priority." };
  }
  if (c.type === "place-mine")
    return validateMine(state, c.playerId, c.sentinelId);
  if (c.type === "combat-stim")
    return validateStim(state, c.playerId, c.entityIds);
  if (c.type === "dig-trench")
    return validateTrench(state, c.playerId, c.sentinelId, c.tileX, c.tileY);
  if (c.type === "fill-trench")
    return validateFillTrench(
      state,
      c.playerId,
      c.sentinelId,
      c.tileX,
      c.tileY,
    );
  if (c.type === "sell") return validateSell(state, c.playerId, c.entityIds);
  if (c.type === "upgrade-unit")
    return validateUnitUpgrade(state, c.playerId, c.upgrade, c.entityIds);
  if (c.type === "camouflage")
    return validateCamouflage(state, c.playerId, c.entityIds);
  if (c.type === "board-cable-car")
    return validateCableCarBoarding(state, c.playerId, c.station, c.entityIds);
  if (c.type === "unload")
    return validateUnload(state, c.playerId, c.entityIds);
  if (c.type === "board")
    return validateBoard(state, c.playerId, c.entityIds, c.transportId);
  if (c.type === "enter-repair-depot")
    return validateEnterRepairDepot(state, c.playerId, c.entityIds, c.depotId);
  if (c.type === "rearm") {
    const result = validateRearm(state, c.playerId, c.entityIds);
    return result.ok ? { ok: true } : { ok: false, reason: result.reason };
  }
  if (c.type === "return-cargo") {
    const result = validateReturnCargo(state, c.playerId, c.harvesterId);
    return result.ok ? { ok: true } : result;
  }
  if (c.type === "clear-obstacle")
    return validateClearObstacle(
      state,
      c.playerId,
      c.entityIds,
      c.tileX,
      c.tileY,
    );
  if (c.type === "build-pontoon")
    return validateBuildPontoon(
      state,
      c.playerId,
      c.entityIds,
      c.tileX,
      c.tileY,
    );
  if (
    c.type === "produce" ||
    c.type === "cancel" ||
    c.type === "reorder-production"
  ) {
    // The command field is `headquartersId`, but a port trains units too.
    const hq = state.entities.find((e) => e.id === c.headquartersId);
    if (!hq || hq.owner !== c.playerId || !isProducer(hq))
      return { ok: false, reason: "Select your headquarters." };
    if (hq.construction > 0)
      return { ok: false, reason: "It is still being built." };

    if (c.type === "reorder-production") {
      if (hq.kind !== "headquarters")
        return {
          ok: false,
          reason: "Only headquarters queues can be reordered.",
        };

      if (
        !Number.isSafeInteger(c.productionId) ||
        !Number.isSafeInteger(c.adjacentId)
      )
        return { ok: false, reason: "Invalid production item." };

      const index = hq.queue.findIndex((item) => item.id === c.productionId);
      const otherIndex = hq.queue.findIndex((item) => item.id === c.adjacentId);

      return index >= 1 &&
        otherIndex >= 1 &&
        ((c.direction === "up" && otherIndex === index - 1) ||
          (c.direction === "down" && otherIndex === index + 1))
        ? { ok: true }
        : { ok: false, reason: "Queued units are no longer adjacent." };
    }
    if (c.type === "cancel") {
      if (Object.hasOwn(c, "productionId"))
        return Number.isSafeInteger(c.productionId) &&
          hq.queue.some((item) => item.id === c.productionId)
          ? { ok: true }
          : {
              ok: false,
              reason: "That unit is no longer in the production queue.",
            };
      return hq.queue.length
        ? { ok: true }
        : { ok: false, reason: "Production queue is empty." };
    }
    if (!isUnitKind(c.kind)) return { ok: false, reason: "Unknown unit type." };
    if (!availableInMode(c.kind, state.mode))
      return {
        ok: false,
        reason: "This unit is unavailable in Naval Warfare.",
      };
    if (!producerSupports(c.kind, hq.kind, state.mode))
      return {
        ok: false,
        reason:
          hq.kind === "port"
            ? "A port builds ships only."
            : "Ships are built at a port.",
      };
    const pending = state.commands.filter(
      (cmd) => cmd.type === "produce" && cmd.playerId === c.playerId,
    );
    if (
      c.kind === "scout" &&
      (hasScout(state, c.playerId) ||
        pending.some((cmd) => cmd.type === "produce" && cmd.kind === "scout"))
    )
      return { ok: false, reason: SCOUT_LIMIT_REASON };
    const pendingHere = pending.filter(
      (cmd) => cmd.type === "produce" && cmd.headquartersId === hq.id,
    );
    if (hq.queue.length + pendingHere.length >= QUEUE_LIMIT)
      return { ok: false, reason: "Production queue is full." };
    // Earlier harvest orders still waiting to apply raise this one's price.
    const pendingHarvests = pending.filter(
      (cmd) => cmd.type === "produce" && isHarvester(cmd.kind),
    ).length;
    if (
      availableCredits(state, c.playerId) <
      productionPrice(state, c.playerId, c.kind, pendingHarvests)
    )
      return { ok: false, reason: "Not enough credits." };
    if (
      state.entities.filter((e) => e.owner === c.playerId && isUnit(e)).length +
        countCableCarPassengers(state, c.playerId) +
        countTransportPassengers(state, c.playerId) +
        countRepairDepotOccupants(state, c.playerId) +
        countGarrisonOccupants(state, c.playerId) +
        queuedUnits(state, c.playerId) +
        pending.length >=
      POPULATION_LIMIT
    )
      return { ok: false, reason: "Unit capacity reached." };
    return { ok: true };
  }
  if (
    ![
      "move",
      "attack-move",
      "attack",
      "escort",
      "harvest",
      "stop",
      "hold-position",
      "patrol",
      "scatter",
    ].includes(c.type as string)
  )
    return { ok: false, reason: "Unknown order." };
  if (
    !Array.isArray(c.entityIds) ||
    c.entityIds.length < 1 ||
    c.entityIds.length > 200 ||
    c.entityIds.some((id) => !Number.isSafeInteger(id))
  )
    return { ok: false, reason: "Select at least one unit." };
  const units = c.entityIds.map((id) =>
    state.entities.find((e) => e.id === id),
  );
  if (units.some((e) => !e || e.owner !== c.playerId || !canMove(e.kind)))
    return { ok: false, reason: "Orders require your own units." };
  if (units.some((e) => e?.tunnel))
    return {
      ok: false,
      reason: "Underground units automatically continue to the opposite exit.",
    };
  if (c.type === "hold-position" && !units.some((e) => e && canHoldPosition(e)))
    return {
      ok: false,
      reason: "Select combat units (excluding UAVs) to hold position.",
    };
  // Entrenched infantry stays protected (#756), so a selection of only
  // entrenched units has nothing to scatter.
  if (c.type === "scatter" && !units.some((e) => e && canScatter(state, e)))
    return { ok: false, reason: "Select infantry that can scatter." };
  if (
    c.type === "escort" &&
    (!escortTarget(state, c.playerId, c.targetId) ||
      units.some(
        (entity) =>
          !entity ||
          entity.health <= 0 ||
          DEFINITIONS[entity.kind].behavior !== "combat",
      ))
  )
    return {
      ok: false,
      reason: "Select Sentinels and a friendly Harvester to escort.",
    };
  if (c.type === "move" || c.type === "attack-move" || c.type === "patrol") {
    if (
      c.type !== "patrol" &&
      c.queued !== undefined &&
      typeof c.queued !== "boolean"
    )
      return { ok: false, reason: "Invalid queued movement flag." };
    const p = c.destination as Point | undefined;
    if (
      !p ||
      !Number.isSafeInteger(p.x) ||
      !Number.isSafeInteger(p.y) ||
      p.x < 0 ||
      p.y < 0 ||
      p.x >= state.map.width * TILE ||
      p.y >= state.map.height * TILE
    )
      return { ok: false, reason: "Destination is outside the battlefield." };
    if (c.type !== "patrol" && c.lineEnd !== undefined) {
      const end = c.lineEnd as Point | undefined;
      if (
        !end ||
        !Number.isSafeInteger(end.x) ||
        !Number.isSafeInteger(end.y) ||
        end.x < 0 ||
        end.y < 0 ||
        end.x >= state.map.width * TILE ||
        end.y >= state.map.height * TILE
      )
        return {
          ok: false,
          reason: "Line deployment endpoint is outside the battlefield.",
        };
    }
    if (c.type === "patrol") return validatePatrol(state, units, p);
  }
  if (c.type === "attack") {
    const player = c.playerId;
    const target = state.entities.find(
      // Hidden enemies and missing IDs receive the same rejection.
      (e) =>
        e.id === c.targetId &&
        e.owner !== c.playerId &&
        e.health > 0 &&
        canObserve(state, player, e),
    );
    if (!target) return { ok: false, reason: "Choose an enemy target." };
    if (units.some((e) => !canAttack(e!.kind)))
      return { ok: false, reason: "Selected units cannot attack." };
    if (
      !isDroneTarget(target.kind) &&
      units.some((e) => DEFINITIONS[e!.kind].behavior === "intercept")
    )
      return {
        ok: false,
        reason: "Select an enemy Tank or infantry unit for the drone.",
      };
    if (units.some((e) => !canTarget(e!, target)))
      return {
        ok: false,
        reason: targetLayerRefusal(
          units.filter((e): e is NonNullable<typeof e> => Boolean(e)),
          target,
        ),
      };
    // Restricted weapons (TARGET_RULES) refuse illegal targets with a reason.
    for (const unit of units) {
      const check = orderTargetCheck(unit!.kind, target.kind);
      if (!check.ok) return check;
    }
  }
  if (c.type === "attack") {
    const target = state.entities.find((e) => e.id === c.targetId);
    if (target && protectedTunnel(state, target))
      return {
        ok: false,
        reason:
          "Tunnel entrances are protected from enemy attacks until construction finishes.",
      };
    if (target && units.some((e) => !sameBattlefield(e!, target)))
      return { ok: false, reason: "That target is underground." };
  }
  if (c.type === "harvest") {
    const player = c.playerId;
    if (
      units.some((e) => DEFINITIONS[e!.kind].behavior !== "harvest") ||
      !state.map.deposits.some(
        (d) =>
          d.id === c.depositId &&
          d.amount > 0 &&
          // A salvage pile exists only where the player has explored, so an
          // order on a hidden pile is refused like a missing deposit. With
          // live sight a pile is known once seen (#358): it appears where a
          // Harvester was destroyed, so an unseen one would give that away.
          (!d.salvage ||
            (state.liveSight
              ? state.rememberedDeposits[player].some((m) => m.id === d.id)
              : pointExplored(state, player, d))),
      )
    )
      return {
        ok: false,
        reason: "Choose a harvester and an active resource deposit.",
      };
    if (
      !depositKnownOpenTo(
        state,
        player,
        state.map.deposits.find((d) => d.id === c.depositId)!,
      )
    )
      return { ok: false, reason: "That deposit is in enemy territory." };
  }
  return { ok: true };
}

/** Accepts unknown input so malformed browser/replay commands cannot enter state. */
export function submitCommand(state: GameState, input: unknown): CommandResult {
  const result = validateCommand(state, input);
  if (result.ok) {
    try {
      const command = structuredClone(input) as GameCommand;
      // Command inputs must remain safe to serialize, including unusual JS callers.
      JSON.stringify(command);
      state.commands.push(command);
    } catch {
      return { ok: false, reason: "Command cannot be serialized." };
    }
  }
  return result;
}
