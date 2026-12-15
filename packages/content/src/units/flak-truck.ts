import type { UnitDefinition } from "@bac/shared";

/**
 * Light mobile anti-air vehicle (#429). Fast enough to escort ground armies
 * and intercept Aircraft raiders, Anti-Tank Drones, and Strike Drones with
 * longer range and higher anti-air DPS than a static Turret. Targets air
 * only and carries light armor, so ground forces (Sentinels, Tanks, RPG
 * Soldiers) can eliminate it to open an army up to air raids.
 */
export const flakTruckDefinition: UnitDefinition = {
  name: "Flak Truck",
  description: "Fast mobile anti-air vehicle; targets air only",
  category: "unit",
  behavior: "combat",
  health: 160,
  cost: 160,
  buildTicks: 140,
  movement: { speed: 105 },
  radius: 240,
  // Sight covers full weapon reach plus target radii and tile diagonal
  // (range + 1500, matching Turret, Tank, Medic, and Sniper Tower).
  vision: 6500,
  shield: 0,
  armor: "light",
  // Rapid autocannon/flak burst: full damage vs. light flyers and participates
  // in Strike Drone interception alongside Turrets.
  weapon: { class: "rifle", damage: 25, range: 5000, cooldown: 10 },
  targets: ["air"],
};
