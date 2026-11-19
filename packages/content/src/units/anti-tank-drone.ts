import type { UnitDefinition } from "@bac/shared";
import { tankDefinition } from "./tank";

export const ANTI_TANK_DRONE_IMPACT_FRACTION = 0.5;

export const antiTankDroneDefinition: UnitDefinition = {
  name: "Anti-Tank Drone",
  description: "Single-use interceptor against Tanks",
  category: "unit",
  layer: "air",
  armor: "light",
  weapon: null,
  behavior: "intercept",
  health: 90,
  cost: 500,
  buildTicks: Math.ceil(tankDefinition.buildTicks / 2),
  speed: 240,
  vision: 5000,
  radius: 180,
  // Impact damage is calculated from the target’s maximum health.
  damage: 0,
  range: 180,
  cooldown: 1,
  shield: 0,
};
