import type { DamageObserver } from "../entities";
import type { Entity, GameState } from "@bac/shared";
import { DEFINITIONS } from "@bac/content";
import { setOrder } from "../orders";
import { harvesting } from "./harvesting";
import { move } from "./movement";
import { updateCombatUnit } from "./combat";
import { updateDefense } from "./defense";
import { updateRobotDog } from "./robot-dog";
function updateHarvester(state: GameState, entity: Entity): void {
  if (entity.order.type === "harvest" || entity.order.type === "return-cargo")
    harvesting(state, entity);
  else if (
    entity.order.type === "move" ||
    entity.order.type === "attack-move"
  ) {
    if (move(state, entity, entity.order.destination))
      setOrder(entity, { type: "idle" });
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
};
export function updateUnit(
  state: GameState,
  entity: Entity,
  observer?: DamageObserver,
): void {
  behaviors[DEFINITIONS[entity.kind].behavior](state, entity, observer);
}
