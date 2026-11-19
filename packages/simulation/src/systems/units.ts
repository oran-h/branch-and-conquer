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
function updateHarvester(state: GameState, entity: Entity): void {
  if (entity.order.type === "harvest" || entity.order.type === "return-cargo")
    harvesting(state, entity);
  else if (
    entity.order.type === "move" ||
    entity.order.type === "attack-move"
  ) {
    if (move(state, entity, entity.order.destination)) advanceMoveOrder(entity);
  }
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
  stationary: () => {},
  defense: updateDefense,
  disarm: updateRobotDog,
  intercept: updateInterceptor,
};
export function updateUnit(
  state: GameState,
  entity: Entity,
  observer?: DamageObserver,
): void {
  behaviors[DEFINITIONS[entity.kind].behavior](state, entity, observer);
}
