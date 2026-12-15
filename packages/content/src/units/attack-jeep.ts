import type { UnitDefinition } from "@bac/shared";

export const attackJeepDefinition: UnitDefinition = {
  name: "Attack Jeep",
  description: "Fast open-top vehicle with a fixed driver and gunner",
  category: "unit",
  behavior: "combat",
  health: 180,
  cost: 225,
  buildTicks: 220,
  movement: { speed: 130 },
  radius: 260,
  vision: 4500,
  shield: 0,
  armor: "light",
  weapon: {
    class: "rifle",
    damage: 8,
    range: 2500,
    cooldown: 30,
    burst: { shots: 3, interval: 3 },
  },
  targets: ["ground"],
  firesWhileMoving: true,
  interceptsDrones: false,
};
