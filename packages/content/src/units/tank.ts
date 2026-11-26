import type { UnitDefinition } from "@bac/shared";
/** Heavy unit: few hard-hitting shots, slow and costly to build. */
export const tankDefinition: UnitDefinition = {
  name: "Tank",
  description: "Heavy armored unit",
  category: "unit",
  behavior: "combat",
  health: 450,
  cost: 300,
  buildTicks: 300,
  speed: 55,
  radius: 300,
  damage: 60,
  range: 3500,
  vision: 5000,
  cooldown: 45,
  shield: 0,
  armor: "heavy",
  weapon: "cannon",
  // Ground-only heavy armor (#429); vulnerable to air raids if unescorted.
  targets: ["ground"],
};
