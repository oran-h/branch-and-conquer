import { TILE, TICKS_PER_SECOND, type UnitDefinition } from "@bac/shared";
import { soldierDefinition } from "./soldier";

export const ROBOT_DOG_DISARM_TICKS = 5 * TICKS_PER_SECOND;

export const robotDogDefinition: UnitDefinition = {
  name: "Robot Dog",
  description: "Clears enemy mines",
  category: "unit",
  behavior: "disarm",
  health: 75,
  cost: 200,
  buildTicks: Math.ceil(soldierDefinition.buildTicks / 2),
  speed: 115,
  radius: 175,
  vision: 5 * TILE,
  damage: 0,
  range: 0,
  cooldown: 0,
  shield: 0,
  armor: "light",
  weapon: null,
};
