import { TICKS_PER_SECOND, type UnitDefinition } from "@bac/shared";

export const scoutDefinition: UnitDefinition = {
  name: "Scout",
  description: "Fast, unarmed infantry that explores on its own",
  category: "unit",
  behavior: "scout",
  health: 80,
  cost: 500,
  buildTicks: 60 * TICKS_PER_SECOND,
  movement: { speed: 105 },
  radius: 185,
  vision: 7000,
  shield: 0,
  armor: "light",
};
