import type { DamageObserver } from "../entities";
import type { Entity, GameState } from "@bac/shared";
import { DEFINITIONS, type TerritoryRules } from "@bac/content";
import { advanceMoveOrder } from "../orders";
import { harvesting } from "./harvesting";
import { move } from "./movement";
import { updateCombatUnit } from "./combat";
import { updateInterceptor } from "./interceptor";
import { updateDefense } from "./defense";
import { updateBeacon } from "./storms";
import { approachCableCar } from "./cable-car";
import { updateBulldozer } from "./clearing";
import { updateBridgelayer } from "./pontoons";
import { updateUav } from "./uav";
import { updateTransport } from "./transport";
import { updateExtractor } from "./extraction";
import { approachCapture, updateEngineer } from "./engineering";
import { approachInfiltration, updateThief } from "./infiltration";
import { approachTransport } from "./passengers";
import { approachRepairDepot } from "./repair-depot";
import { approachGarrison } from "../garrisons/entry";
import { updateScout } from "./scout";
import type { CombatPhase } from "./combat-queue";
function updateHarvester(
  state: GameState,
  entity: Entity,
  _observer?: DamageObserver,
  territory?: TerritoryRules,
): void {
  if (entity.order.type === "harvest" || entity.order.type === "return-cargo")
    harvesting(state, entity, territory);
  else if (
    entity.order.type === "move" ||
    entity.order.type === "attack-move"
  ) {
    const result = move(state, entity, entity.order.destination, {
      settleInCrowd: true,
    });
    if (result === "arrived" || result === "unreachable")
      advanceMoveOrder(entity);
  }
}

/** A building that does not fight (a port) only counts down its construction. */
function updateStationary(_state: GameState, entity: Entity): void {
  if (entity.construction > 0) entity.construction--;
}

type UnitSystem = (
  state: GameState,
  entity: Entity,
  observer?: DamageObserver,
  territory?: TerritoryRules,
) => void;
const behaviors: Record<
  (typeof DEFINITIONS)[keyof typeof DEFINITIONS]["behavior"],
  UnitSystem
> = {
  combat: (state, entity, observer) =>
    updateCombatUnit(state, entity, observer),
  scout: updateScout,
  harvest: updateHarvester,
  stationary: updateStationary,
  defense: updateDefense,
  beacon: (_state, entity) => updateBeacon(entity),
  clear: updateBulldozer,
  bridge: updateBridgelayer,
  intercept: updateInterceptor,
  transport: updateTransport,
  extract: updateExtractor,
  capture: updateEngineer,
  infiltrate: updateThief,
};
export function updateUnit(
  state: GameState,
  entity: Entity,
  observer?: DamageObserver,
  territory?: TerritoryRules,
  phase: CombatPhase = "all",
): void {
  if (entity.order.type === "enter-garrison")
    return phase === "fire" ? undefined : approachGarrison(state, entity);
  // An Engineer (#142) captures an enemy building on arrival.
  if (entity.order.type === "capture")
    return phase === "fire" ? undefined : approachCapture(state, entity);
  // A Thief (#830) steals credits on arrival at an enemy Refinery.
  if (entity.order.type === "infiltrate")
    return phase === "fire" ? undefined : approachInfiltration(state, entity);
  if (entity.order.type === "board-cable-car")
    return phase === "fire" ? undefined : approachCableCar(state, entity);
  // A Sentinel walking to a Troop Transport (#392) boards it on arrival.
  if (entity.order.type === "board-transport")
    return phase === "fire" ? undefined : approachTransport(state, entity);
  // A damaged vehicle driving to a Repair Depot (#747) enters on arrival and
  // fires while waiting beside a busy bay during the combat fire phase.
  if (entity.order.type === "enter-repair-depot")
    return approachRepairDepot(state, entity, observer, phase);
  // A UAV (#589) has its own flight, loiter and munitions rules; attack orders
  // fire in the combat phase and fly in the movement phase.
  if (entity.uav) return updateUav(state, entity, observer, phase);
  const behavior = DEFINITIONS[entity.kind].behavior;
  if (phase === "fire") {
    if (behavior === "defense") return updateDefense(state, entity, observer);
    if (behavior === "combat")
      return updateCombatUnit(state, entity, observer, "fire");
    return;
  }
  if (phase === "move") {
    if (behavior === "defense") return;
    if (behavior === "combat")
      return updateCombatUnit(state, entity, observer, "move");
  }
  // Only the harvester behaviour reads the territory rules (#365).
  behaviors[behavior](state, entity, observer, territory);
}
