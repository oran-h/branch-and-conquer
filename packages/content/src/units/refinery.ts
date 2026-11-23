import type { UnitDefinition } from "@bac/shared";

export const refineryDefinition: UnitDefinition = {
  name: "Refinery",
  description: "Crystal drop-off near a deposit",
  category: "building",
  behavior: "stationary",
  health: 360,
  cost: 300,
  buildTicks: 240,
  speed: 0,
  radius: 450,
  damage: 0,
  range: 0,
  cooldown: 0,
  shield: 0,
  armor: "structure",
  weapon: null,
  vision: 2500,
};
