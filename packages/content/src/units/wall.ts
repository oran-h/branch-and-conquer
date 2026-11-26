import type { UnitDefinition } from "@bac/shared";

export const wallDefinition: UnitDefinition = {
  name: "Defensive Wall",
  description: "Passive barrier that blocks ground units",
  category: "building",
  behavior: "stationary",
  health: 240,
  cost: 60,
  buildTicks: 100,
  speed: 0,
  radius: 450,
  damage: 0,
  range: 0,
  cooldown: 0,
  vision: 2000,
  shield: 0,
  armor: "structure",
  weapon: null,
};
