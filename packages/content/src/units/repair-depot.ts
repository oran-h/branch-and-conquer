import type { UnitDefinition } from "@bac/shared";

/**
 * A 3×3 hangar for ground vehicles (#747), large enough for the biggest of
 * them, the Artillery. A damaged vehicle ordered into it drives in and
 * leaves the field, is repaired for free while hidden inside, and drives out
 * once whole. It holds one vehicle at a time; others wait beside it. It does
 * not fight. First balance guess, to be tuned by playing.
 */
export const repairDepotDefinition: UnitDefinition = {
  name: "Repair Depot",
  description: "Hangar where damaged vehicles drive in to be repaired",
  category: "building",
  behavior: "stationary",
  health: 1000,
  cost: 400,
  buildTicks: 300,
  radius: 1300,
  vision: 4000,
  shield: 0,
  armor: "structure",
};

/**
 * How a Repair Depot repairs the vehicle inside (#747): `percent` of its
 * maximum health, rounded up, on every tick divisible by `intervalTicks`.
 * 5% per second takes a vehicle from wrecked to whole in 20 seconds.
 */
export const REPAIR_DEPOT = { percent: 5, intervalTicks: 20 } as const;
