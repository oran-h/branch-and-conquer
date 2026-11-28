import type { UnitDefinition } from "@bac/shared";
export const harvesterDefinition: UnitDefinition = {
  name: "Harvester",
  description: "Resource collection",
  category: "unit",
  behavior: "harvest",
  health: 280,
  cost: 220,
  buildTicks: 180,
  movement: { speed: 60 },
  radius: 290,
  vision: 4000,
  shield: 0,
  armor: "light",
};
