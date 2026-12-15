import { TICKS_PER_SECOND, type UnitDefinition } from "@bac/shared";

export const FREEZE_TICKS = 2 * TICKS_PER_SECOND;
export const FREEZE_IMMUNITY_TICKS = 3 * TICKS_PER_SECOND;
export const FREEZE_COOLDOWN_TICKS = 5 * TICKS_PER_SECOND;
export const FREEZE_FLIGHT_TICKS = 8;
export const FREEZE_RANGE = 1800;

export const cryoTrooperDefinition: UnitDefinition = {
  name: "Cryo Trooper",
  description: "Freeze one enemy ground unit with an aimed shot",
  category: "unit",
  behavior: "combat",
  health: 130,
  cost: 160,
  buildTicks: 140,
  movement: { speed: 70 },
  radius: 185,
  vision: 5000,
  shield: 0,
  armor: "light",
  weapon: {
    class: "rifle",
    damage: 1,
    range: FREEZE_RANGE,
    cooldown: FREEZE_COOLDOWN_TICKS,
  },
  targets: ["ground"],
  setupTicks: 1,
  interceptsDrones: false,
};
