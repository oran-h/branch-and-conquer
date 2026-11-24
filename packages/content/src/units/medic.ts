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
  speed: 85,
  radius: 185,
  damage: 5,
  range: 4000,
  vision: 5500,
  cooldown: 20,
  shield: 0,
  // Rifles cannot bring down the Attack Helicopter: only Tanks, Turrets
  // and dedicated anti-air answer it.
  targets: ["ground"],
  armor: "light",
  weapon: "rifle",
};
