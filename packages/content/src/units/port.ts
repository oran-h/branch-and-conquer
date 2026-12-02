import type { UnitDefinition } from "@bac/shared";
/**
 * A harbor on a river bank. It trains ships (see `producer` on the Gunboat),
 * does not fight, and is built like a defense: placed on a shore tile of the
 * builder's territory connected to its headquarters (#365). A finished Port
 * repairs its owner's ships nearby (`REPAIR_STATIONS`, #743). First balance
 * guess, to be tuned by playing (#312).
 */
export const portDefinition: UnitDefinition = {
  name: "Port",
  description:
    "Harbor on a river bank that builds ships and repairs them nearby",
  category: "building",
  behavior: "stationary",
  health: 500,
  cost: 300,
  buildTicks: 300,
  radius: 600,
  vision: 5000,
  shield: 0,
  armor: "structure",
};
