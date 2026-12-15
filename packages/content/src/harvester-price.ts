import type { UnitKind } from "@bac/shared";
import { BASE_PRICE_HARVESTERS, HARVESTER_PRICE_STEP } from "./rules";
import { DEFINITIONS, isHarvester } from "./units";

/**
 * The price of one more unit of `kind` when its owner already has `n` harvest
 * units alive, queued or inside a Repair Depot. The first BASE_PRICE_HARVESTERS harvest units cost
 * their base price; each further one costs HARVESTER_PRICE_STEP more, so a
 * third Harvester is not the automatic best buy. Every other kind keeps its
 * flat cost.
 */
export function harvestPrice(kind: UnitKind, n: number): number {
  const cost = DEFINITIONS[kind].cost;
  if (!isHarvester(kind)) return cost;
  return (
    cost + HARVESTER_PRICE_STEP * Math.max(0, n - BASE_PRICE_HARVESTERS + 1)
  );
}
