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
  movement: { speed: 55 },
  radius: 300,
  weapon: { class: "cannon", damage: 60, range: 3500, cooldown: 45 },
  vision: 5000,
  shield: 0,
  armor: "heavy",
  // Directional armor (#633): starting values for controlled trials.
  directionalArmor: { front: 75, side: 100, rear: 150 },
  // Ground-only heavy armor (#429); vulnerable to air raids if unescorted.
  targets: ["ground"],
};
