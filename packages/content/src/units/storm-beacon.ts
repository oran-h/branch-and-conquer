import type { UnitDefinition } from "@bac/shared";

/**
 * A late-game building that charges a storm its owner can call anywhere on
 * the map. Both players see its charge, so building one starts a clock the
 * opponent must answer: destroy it, spread out, or race it.
 */
export const stormBeaconDefinition: UnitDefinition = {
  name: "Storm Beacon",
  description: "Charges a lightning storm you can call anywhere on the map",
  category: "building",
  behavior: "beacon",
  // Sturdy enough that a raid needs a real force (about 8 Sentinels), but
  // far weaker than the headquarters, so it is the obvious target to answer it.
  health: 900,
  cost: 2000,
  buildTicks: 600,
  speed: 0,
  radius: 1300,
  damage: 0,
  range: 0,
  cooldown: 0,
  shield: 0,
  armor: "structure",
  weapon: null,
  // Sees about as far as a Turret, so the base around it stays watched.
  vision: 5500,
};
