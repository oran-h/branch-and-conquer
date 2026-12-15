import type { UnitDefinition } from "@bac/shared";

export const artilleryDefinition: UnitDefinition = {
  name: "Artillery",
  description: "Long-range siege fire",
  category: "unit",
  behavior: "combat",
  health: 240,
  cost: 2500,
  buildTicks: 360,
  movement: { speed: 55 },
  radius: 430,
  weapon: { class: "cannon", damage: 100, range: 32000, cooldown: 160 },
  // It sees like a Tank. Beyond that it fires only at what one of its
  // owner's units or buildings currently sees (needsSpotter).
  vision: 5000,
  needsSpotter: true,
  shield: 0,
  // A siege gun for buildings and ground troops. With a map-wide range and an
  // instant hit it would otherwise delete any Aircraft (90 health) from across
  // the battlefield, so, like the Sniper Tower, it cannot target flyers.
  targets: ["ground"],
  armor: "light",
};
