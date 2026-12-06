import type { UnitDefinition } from "@bac/shared";

export const refineryDefinition: UnitDefinition = {
  name: "Refinery",
  description: "Crystal drop-off near a deposit",
  category: "building",
  behavior: "stationary",
  health: 360,
  cost: 300,
  buildTicks: 240,
  radius: 450,
  shield: 0,
  armor: "structure",
  vision: 2500,
};
