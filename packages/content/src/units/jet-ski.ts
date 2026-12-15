import type { UnitDefinition } from "@bac/shared";

/** A Sentinel and its watercraft are one combat unit, without passenger orders. */
export const jetSkiDefinition: UnitDefinition = {
  name: "Sentinel Jet Ski",
  description: "Fast, lightly armored watercraft with a rifle-armed Sentinel",
  category: "unit",
  domain: "water",
  producer: "port",
  behavior: "combat",
  health: 130,
  cost: 160,
  buildTicks: 160,
  movement: { speed: 125 },
  radius: 260,
  vision: 5000,
  shield: 0,
  armor: "light",
  weapon: { class: "rifle", damage: 13, range: 3500, cooldown: 18 },
  targets: ["ground"],
};
