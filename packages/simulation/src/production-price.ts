import type { GameState, PlayerId, UnitKind } from "@bac/shared";
import { harvestPrice, isHarvester } from "@bac/content";
import { isProducer } from "./commands/producers";

/**
 * The harvest units `owner` has: living Harvesters and Heavy Harvesters,
 * including one being repaired inside a Repair Depot (#747), plus the
 * harvest items waiting in any of its production queues. A Harvester that
 * drives into a depot keeps its place in the escalating price.
 */
export function harvestUnits(
  state: Readonly<GameState>,
  owner: PlayerId,
): number {
  let count = 0;
  for (const entity of state.entities) {
    if (entity.owner !== owner) continue;
    if (isHarvester(entity.kind) && entity.health > 0) count++;
    const inside = entity.repairBay;
    if (inside && isHarvester(inside.kind) && inside.health > 0) count++;
    if (isProducer(entity))
      for (const item of entity.queue) if (isHarvester(item.kind)) count++;
  }
  return count;
}

/**
 * Credits `owner` pays to order one `kind` now. `pendingHarvests` counts
 * harvest orders already submitted but not yet applied, which will be priced
 * (and queued) ahead of this one.
 */
export function productionPrice(
  state: Readonly<GameState>,
  owner: PlayerId,
  kind: UnitKind,
  pendingHarvests = 0,
): number {
  if (!isHarvester(kind)) return harvestPrice(kind, 0);
  return harvestPrice(kind, harvestUnits(state, owner) + pendingHarvests);
}
