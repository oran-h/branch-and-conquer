import type { UnitDefinition } from "@bac/shared";

// The Harvester 3000 Pro Max, a Heavy Harvester (#251). It shares every
// harvest, return-cargo, escort and alert rule with the Harvester through the
// harvest behavior. It carries three loads per trip, so it makes fewer slow
// trips on a long route, but it is slower, costs much more and is filled at the
// same rate: on a short route it earns about what a Harvester earns. Heavy
// armor halves rifle fire, while cannons (Tank, RPG soldier) deal extra.
export const heavyHarvesterDefinition: UnitDefinition = {
  name: "Harvester 3000 Pro Max",
  description: "Heavy Harvester: slow, armored, carries three loads",
  category: "unit",
  behavior: "harvest",
  health: 420,
  cost: 400,
  buildTicks: 300,
  speed: 45,
  radius: 300,
  damage: 0,
  range: 0,
  cooldown: 0,
  vision: 4000,
  shield: 0,
  cargoCapacity: 300,
  armor: "heavy",
  weapon: null,
};
