import type { UnitDefinition } from "@bac/shared";
export const aircraftDefinition: UnitDefinition = {
  name: "Aircraft",
  description: "Fast flyer that raids ground targets",
  category: "unit",
  behavior: "combat",
  // A raider: about twice a Sentinel's speed, fragile, and dearer than a
  // Sentinel. It flies over rocks, buildings and ground units, but Sentinels
  // and Turrets can shoot it down, so it needs to strike and leave. It hits
  // ground targets only and is not affected by mines or airstrikes. See
  // aircraft.test.ts for the raid and escort trials. (Mines already skip every
  // flyer; the Anti-Tank Drone is still hit by an airstrike, as released, so
  // the airstrike exemption is this explicit flag and not the air layer.)
  health: 90,
  cost: 220,
  buildTicks: 220,
  speed: 170,
  radius: 200,
  damage: 10,
  range: 2500,
  cooldown: 12,
  // Sees as far as a Sentinel (and past its own 2500 range, as the fog of war
  // rules require); a flyer's edge is its speed and terrain, not a wider view.
  vision: 4000,
  shield: 0,
  // A fragile frame with a light machine gun, like the Sentinel's rifle: full
  // damage to light armor and structures, half to a Tank's heavy armor.
  armor: "light",
  weapon: "rifle",
  layer: "air",
  targets: ["ground"],
  evadesAirstrikes: true,
};
