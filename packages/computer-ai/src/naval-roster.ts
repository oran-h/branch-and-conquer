import type { Entity, UnitKind } from "@bac/shared";

/** Replenish a 1 Jet Ski / 2 Gunboat / 1 Warship fleet from observed survivors.
 * No private counter: a resumed match makes the same purchasing decision.
 */
export function navalRecruit(ships: readonly Pick<Entity, "kind">[]): UnitKind {
  const count = (kind: UnitKind) =>
    ships.filter((ship) => ship.kind === kind).length;
  const heavy = count("warship");
  if (count("jet-ski") <= heavy) return "jet-ski";
  if (count("gunboat") < 2 * (heavy + 1)) return "gunboat";
  return "warship";
}
