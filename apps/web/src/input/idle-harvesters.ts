import type { Entity } from "@bac/shared";

export function idleHarvesters(entities: readonly Entity[]): Entity[] {
  return entities
    .filter(
      (entity) =>
        entity.owner === 0 &&
        entity.kind === "harvester" &&
        entity.health > 0 &&
        entity.order.type === "idle",
    )
    .sort((a, b) => a.id - b.id);
}

export function nextIdleHarvester(
  harvesters: readonly Entity[],
  selection: readonly number[],
): Entity | undefined {
  if (selection.length === 1) {
    const selected = harvesters.findIndex((unit) => unit.id === selection[0]);
    if (selected >= 0) return harvesters[selected + 1] ?? harvesters[0];
  }
  return harvesters[0];
}
