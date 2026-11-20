import type { UnitDefinition } from "@bac/shared";

export const artilleryDefinition: UnitDefinition = {
  name: "Artillery",
  description: "Long-range siege fire",
  category: "unit",
  behavior: "combat",
  health: 240,
  cost: 2500,
  buildTicks: 360,
  speed: 55,
  radius: 430,
  damage: 100,
  range: 32000,
  // It sees like a Tank. Beyond that it fires only at what one of its
  // owner's units or buildings currently sees (needsSpotter).
  vision: 5000,
  needsSpotter: true,
  cooldown: 160,
  shield: 0,
  armor: "light",
  weapon: "cannon",
};
