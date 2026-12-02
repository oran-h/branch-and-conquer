import type { Entity } from "@bac/shared";
import { canMove, DEFINITIONS } from "@bac/content";

export function actionableCombatUnits(entities: readonly Entity[]): Entity[] {
  return entities.filter(
    (entity) =>
      entity.owner === 0 &&
      !entity.tunnel &&
      canMove(entity.kind) &&
      DEFINITIONS[entity.kind].behavior === "combat",
  );
}

export function damagedCombatUnits(entities: readonly Entity[]): Entity[] {
  return actionableCombatUnits(entities).filter(
    (entity) => entity.health > 0 && entity.health < entity.maxHealth,
  );
}
