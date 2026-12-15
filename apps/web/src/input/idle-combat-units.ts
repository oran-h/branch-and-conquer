import type { Entity } from "@bac/shared";
import { DEFINITIONS } from "@bac/content";
import { isUnit } from "@bac/simulation";

/**
 * Living, selectable, player-owned combat units with no active order. A UAV
 * flying home to rearm (#589) also holds an idle order, but it is committed:
 * the next order would cancel its sortie, so it is not available. A circling
 * UAV is.
 */
export function idleCombatUnits(entities: readonly Entity[]): Entity[] {
  return entities
    .filter(
      (entity) =>
        entity.owner === 0 &&
        entity.health > 0 &&
        !entity.tunnel &&
        isUnit(entity) &&
        DEFINITIONS[entity.kind].behavior === "combat" &&
        entity.order.type === "idle" &&
        !entity.uav?.returning,
    )
    .sort((a, b) => a.id - b.id);
}
