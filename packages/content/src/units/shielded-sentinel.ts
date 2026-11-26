import type { UnitDefinition } from "@bac/shared";

export const shieldedSentinelDefinition: UnitDefinition = {
  name: "Shielded Sentinel",
  description: "Sentinel with a one-use energy shield",
  category: "unit",
  behavior: "combat",
  health: 110,
  cost: 150,
  buildTicks: 150,
  speed: 70,
  radius: 185,
  damage: 13,
  range: 3000,
  vision: 5000,
  cooldown: 15,
  shield: 100,
  armor: "light",
  weapon: "rifle",
  // Ground-only frontline infantry (#328, #429); escort with Flak Trucks against air.
  targets: ["ground"],
};
