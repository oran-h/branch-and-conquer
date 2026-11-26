import type { UnitDefinition } from "@bac/shared";
export const turretDefinition: UnitDefinition = {
  name: "Turret",
  description: "Static defense near your base",
  category: "building",
  behavior: "defense",
  // Balanced so 3 Sentinels can destroy a finished turret (losing ~2) and
  // 4–5 overwhelm it (losing ~1), while 2 cannot: see buildings.test.ts.
  // It costs the same as 3 Sentinels, so stacking turrets does not pay.
  health: 400,
  cost: 270,
  buildTicks: 240,
  speed: 0,
  radius: 450,
  damage: 12,
  range: 4000,
  cooldown: 10,
  vision: 5500,
  shield: 0,
  armor: "structure",
  weapon: "rifle",
  // Baseline base defense hits both ground and air (#429), with shorter range
  // and lower anti-air DPS than the dedicated mobile Flak Truck.
  targets: ["ground", "air"],
};
