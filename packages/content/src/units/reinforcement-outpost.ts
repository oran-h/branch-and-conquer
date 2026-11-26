import { TICKS_PER_SECOND, type UnitDefinition } from "@bac/shared";

export const reinforcementOutpostDefinition: UnitDefinition = {
  name: "Reinforcement Outpost",
  description: "Deploys a Sentinel every 25 seconds after construction",
  category: "building",
  behavior: "stationary",
  health: 500,
  cost: 450,
  buildTicks: 30 * TICKS_PER_SECOND,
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
