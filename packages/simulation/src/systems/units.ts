import type { DamageObserver } from "../entities";
import type { Entity, GameState } from "@bac/shared";
import { DEFINITIONS } from "@bac/content";
import { advanceMoveOrder } from "../orders";
import { harvesting } from "./harvesting";
import { move } from "./movement";
import { updateCombatUnit } from "./combat";
import { updateInterceptor } from "./interceptor";
import { updateDefense } from "./defense";
import { updateRobotDog } from "./robot-dog";
import { approachCableCar } from "./cable-car";
import { updateBulldozer } from "./clearing";
function updateHarvester(state: GameState, entity: Entity): void {
  if (entity.order.type === "harvest" || entity.order.type === "return-cargo")
    harvesting(state, entity);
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
) => void;
const behaviors: Record<
  (typeof DEFINITIONS)[keyof typeof DEFINITIONS]["behavior"],
  UnitSystem
> = {
  combat: updateCombatUnit,
  harvest: updateHarvester,
  stationary: updateStationary,
  defense: updateDefense,
  disarm: updateRobotDog,
  clear: updateBulldozer,
  intercept: updateInterceptor,
};
export function updateUnit(
  state: GameState,
  entity: Entity,
  observer?: DamageObserver,
): void {
  if (entity.order.type === "board-cable-car")
    return approachCableCar(state, entity);
  behaviors[DEFINITIONS[entity.kind].behavior](state, entity, observer);
}
