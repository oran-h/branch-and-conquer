import type { UnitDefinition } from "@bac/shared";

// Infantry with a rocket launcher. Its rockets only hit vehicles and
// buildings (see `TARGET_RULES`), it reaches a little farther than a Tank and
// it reloads slowly, so a Tank that closes in or infantry escorting it can
// still answer it. Values are starting points tuned in play.
export const rpgSoldierDefinition: UnitDefinition = {
  name: "RPG Soldier",
  description: "Rockets that hit vehicles only",
  category: "unit",
  behavior: "combat",
  health: 130,
  cost: 150,
  buildTicks: 120,
  movement: { speed: 75 },
  radius: 185,
  // Sight covers its whole legal reach under fog of war: 3700 + the largest
  // unit radius (Artillery, 430) + half a tile's diagonal (708) = 4838.
  vision: 5000,
  shield: 0,
  armor: "light",
  weapon: { class: "cannon", damage: 120, range: 3700, cooldown: 60 },
  // Rockets fly at ground targets only (#131): no aircraft or drones. Which
  // ground targets it may pick or be ordered at is its TARGET_RULES entry.
  targets: ["ground"],
};
