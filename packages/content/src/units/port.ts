import type { UnitDefinition } from "@bac/shared";
/**
 * A harbor on a river bank. It trains ships (see `producer` on the Gunboat),
 * does not fight, and is built like a defense: placed on a shore tile within
 * `PORT_RADIUS_TILES` of the headquarters. First balance guess, to be tuned
 * by playing (#312).
 */
export const portDefinition: UnitDefinition = {
  name: "Port",
  description: "Harbor on a river bank that builds ships",
  category: "building",
  behavior: "stationary",
  health: 500,
  cost: 300,
  buildTicks: 300,
  speed: 0,
  radius: 600,
  damage: 0,
  range: 0,
  cooldown: 0,
  vision: 5000,
  shield: 0,
  armor: "structure",
  weapon: null,
};
