import { TICKS_PER_SECOND, type UnitDefinition } from "@bac/shared";

export const FLAME_HALF_ANGLE = Math.PI / 6;
export const FLAME_BURN_TICKS = 2 * TICKS_PER_SECOND;
export const FLAME_BURN_INTERVAL = TICKS_PER_SECOND / 2;
export const FLAME_BURN_DAMAGE = 3;

export const flameTrooperDefinition: UnitDefinition = {
  name: "Flame Trooper",
  description: "Short-range cone attack against infantry",
  category: "unit",
  behavior: "combat",
  health: 170,
  cost: 160,
  buildTicks: 140,
  movement: { speed: 70 },
  radius: 225,
  vision: 5000,
  shield: 0,
  armor: "light",
  weapon: { class: "rifle", damage: 18, range: 1800, cooldown: 30 },
  targets: ["ground"],
  setupTicks: 1,
  interceptsDrones: false,
};
