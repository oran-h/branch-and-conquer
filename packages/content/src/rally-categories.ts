import type { EntityKind, RallyCategory } from "@bac/shared";
import { DEFINITIONS } from "./units";
import { isInfantry } from "./units/anti-tank-drone";

export const RALLY_CATEGORIES: readonly RallyCategory[] = [
  "infantry",
  "vehicles",
];

/**
 * Which per-category rally point (#544) a newly produced unit uses: foot
 * soldiers the infantry one, ground combat vehicles (Tank, Artillery, Flak
 * Truck) the vehicles one. Aircraft, the UAV and interceptors fly to the
 * default rally, and units the headquarters never sends to a rally point
 * (Harvesters, the Bulldozer, the Troop Transport, the Scout, ships) and buildings
 * have none.
 *
 * The Attack Dog (#423) is bought on the Infantry tab and runs with the foot
 * soldiers, so it uses the infantry point too. It stays out of `isInfantry`,
 * which decides who a dog can bite and other combat rules.
 */
export function rallyCategoryOf(kind: EntityKind): RallyCategory | null {
  const def = DEFINITIONS[kind];
  if (
    def.category !== "unit" ||
    def.behavior === "scout" ||
    def.layer === "air" ||
    def.domain === "water"
  )
    return null;
  if (isInfantry(kind) || kind === "attack-dog") return "infantry";
  return def.behavior === "combat" ? "vehicles" : null;
}
