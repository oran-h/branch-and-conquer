import type { UnitDefinition } from "@bac/shared";

/**
 * A fast, fragile, unarmed jeep that carries Sentinels across the map (#392).
 * First-guess numbers, not tuned balance: nearly twice a Sentinel's speed, a
 * little more health, and room for four Sentinels, which board and unload on
 * explicit commands. It never fights: losing it is the cost of the trip.
 */
export const troopTransportDefinition: UnitDefinition = {
  name: "Troop Transport",
  description: "Fast unarmed jeep that carries four Sentinels",
  category: "unit",
  behavior: "transport",
  health: 160,
  cost: 150,
  buildTicks: 150,
  movement: { speed: 150 },
  radius: 260,
  vision: 4500,
  shield: 0,
  armor: "light",
  transport: { capacity: 4 },
};
