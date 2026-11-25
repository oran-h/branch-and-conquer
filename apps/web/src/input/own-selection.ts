import type { Entity } from "@bac/shared";

/**
 * The ids in `selected` that are still the player's own pieces, in order.
 * A building the enemy captured (#365) stays observed but is no longer the
 * player's, so it leaves the selection with its commands and buttons.
 */
export function ownSelection(
  selected: readonly number[],
  entities: readonly Pick<Entity, "id" | "owner">[],
): number[] {
  return selected.filter((id) =>
    entities.some((e) => e.id === id && e.owner === 0),
  );
}
