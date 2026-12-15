import type { UnitDefinition } from "@bac/shared";
export const medicDefinition: UnitDefinition = {
  name: "Medic",
  description: "Combat medic: each shot heals nearby allies",
  category: "unit",
  behavior: "combat",
  // Sturdy and armed with a long-reaching sidearm, so it fights from behind
  // the Sentinels (range 3) and heals the front line inside its pulse. Each
  // shot heals; with nothing to shoot it keeps treating the wounded, so a
  // squad recovers between fights. Pulse size lives in HEALERS (healing.ts).
  // Balanced so a Medic is worth clearly more than one extra Sentinel in a
  // squad of four or more, but less than two: see healing.test.ts.
  health: 130,
  cost: 120,
  buildTicks: 120,
  movement: { speed: 85 },
  radius: 185,
  weapon: { class: "rifle", damage: 5, range: 4000, cooldown: 20 },
  vision: 5500,
  shield: 0,
  armor: "light",
  // Ground-only squad support (#328, #429); still heals wounded allies passively under air raids.
  targets: ["ground"],
};
