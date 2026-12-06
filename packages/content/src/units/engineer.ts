import type { UnitDefinition } from "@bac/shared";

// An unarmed Engineer (#142): cheap, slow and fragile, it is used up taking
// an enemy building already below half health, so it needs an escort and
// defenders can stop it. Values are starting points tuned in play.
export const engineerDefinition: UnitDefinition = {
  name: "Engineer",
  description: "Unarmed; captures an enemy building below half health",
  category: "unit",
  behavior: "capture",
  health: 60,
  cost: 120,
  buildTicks: 160,
  movement: { speed: 70 },
  radius: 185,
  vision: 3000,
  shield: 0,
  armor: "light",
};
