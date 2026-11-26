import type { UnitDefinition } from "@bac/shared";

// Infantry whose grenade bursts on its target and hurts every enemy around it
// (blast in its `splash` profile). It shares the Sentinel's range: against packed
// infantry it wins, while spread-out infantry beats it, since a Sentinel
// (110 health) then takes eight grenades and only one is hit at a time. Its
// slow reload makes a Tank, which outranges it, its natural counter. Tuned in
// play from 130 credits / 12 damage / 100 health, which felt too weak.
export const grenadierDefinition: UnitDefinition = {
  name: "Grenadier",
  description: "Grenades hit every enemy in the blast",
  category: "unit",
  behavior: "combat",
  health: 140,
  cost: 150,
  buildTicks: 120,
  speed: 80,
  radius: 185,
  damage: 15,
  range: 3000,
  vision: 5000,
  cooldown: 20,
  shield: 0,
  armor: "light",
  weapon: "explosive",
  // Grenades are lobbed at the ground: they never hit a flying unit, as the
  // target or in the blast (#131).
  targets: ["ground"],
  // The grenade bursts on its target: every enemy whose body, or building
  // whose footprint, the 750 blast touches takes a full shot, the target
  // included.
  splash: { radius: 750, reach: "body", primary: "included", percent: 100 },
};
