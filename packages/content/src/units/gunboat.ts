import type { UnitDefinition } from "@bac/shared";
/**
 * A river ship: it sails only on water and under bridges, trained at a Port.
 * Its cannon outranges a Tank but it is lighter and cannot leave the water.
 * First balance guess, to be tuned by playing (#312).
 */
export const gunboatDefinition: UnitDefinition = {
  name: "Gunboat",
  description: "Armed river ship; carries four Sentinels in Naval Warfare",
  category: "unit",
  domain: "water",
  producer: "port",
  behavior: "combat",
  transport: { capacity: 4 },
  health: 260,
  cost: 250,
  buildTicks: 300,
  movement: { speed: 60 },
  radius: 420,
  vision: 5500,
  shield: 0,
  armor: "light",
  weapon: { class: "cannon", damage: 40, range: 4000, cooldown: 30 },
  // It hits ground-layer targets (ships, units on the bank or on a bridge
  // above it, buildings) and flyers (#372). A ship and a unit on the bridge
  // over it are both ground-layer targets, so each can shoot the other.
  targets: ["ground", "air"],
  // Against a flyer the cannon deals a reduced share, so a lone helicopter
  // still beats one Gunboat but not two (#372 balance trials).
  airDamagePercent: 75,
};
