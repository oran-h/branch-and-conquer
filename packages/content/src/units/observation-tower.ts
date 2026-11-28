import type { UnitDefinition } from "@bac/shared";

// An unarmed watchtower (#351): its value is information, not damage. Once
// built it explores a wide circle around it through ordinary vision, so the
// ground it reveals stays explored like any scouted ground. Values are
// starting points tuned in play.
export const observationTowerDefinition: UnitDefinition = {
  name: "Observation Tower",
  description: "Unarmed; reveals a wide area around it",
  category: "building",
  behavior: "stationary",
  health: 250,
  cost: 250,
  buildTicks: 200,
  radius: 450,
  shield: 0,
  armor: "structure",
  // 14 tiles once finished (a Sniper Tower sees 8.5); a building site's
  // ordinary short sight while under construction.
  vision: 14000,
  constructionVision: 2500,
};
