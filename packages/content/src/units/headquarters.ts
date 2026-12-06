import type { UnitDefinition } from "@bac/shared";
export const headquartersDefinition: UnitDefinition = {
  name: "Headquarters",
  description: "Resource delivery and unit production",
  category: "building",
  behavior: "stationary",
  health: 2400,
  cost: 0,
  buildTicks: 0,
  radius: 1350,
  vision: 8500,
  shield: 0,
  armor: "structure",
};
