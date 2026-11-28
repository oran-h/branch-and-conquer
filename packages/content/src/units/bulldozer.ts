import type { UnitDefinition } from "@bac/shared";

/** Heavy engineering vehicle that clears rock obstacles to open new routes. */
export const bulldozerDefinition: UnitDefinition = {
  name: "Bulldozer",
  description: "Clears rock obstacles to open new paths and build space",
  category: "unit",
  behavior: "clear",
  health: 200,
  cost: 120,
  buildTicks: 100,
  movement: { speed: 75 },
  radius: 295,
  vision: 4000,
  shield: 0,
  armor: "heavy",
};
