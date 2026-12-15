import type { UnitDefinition } from "@bac/shared";

export const wallDefinition: UnitDefinition = {
  name: "Defensive Wall",
  description: "Passive barrier that blocks ground units",
  category: "building",
  behavior: "stationary",
  health: 240,
  cost: 60,
  buildTicks: 100,
  radius: 450,
  vision: 2000,
  shield: 0,
  armor: "structure",
};
