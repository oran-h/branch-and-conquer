import type { UnitDefinition } from "@bac/shared";

// A stationary machine built beside a crystal field (#350). Once finished it
// mines that field's finite stock by itself, so it trades credits now for a
// defended, exposed income later. Values are starting points tuned in play.
export const crystalExtractorDefinition: UnitDefinition = {
  name: "Crystal Extractor",
  description: "Mines a nearby crystal field by itself",
  category: "building",
  behavior: "extract",
  health: 400,
  cost: 500,
  buildTicks: 300,
  speed: 0,
  radius: 450,
  damage: 0,
  range: 0,
  cooldown: 0,
  shield: 0,
  armor: "structure",
  weapon: null,
  vision: 2500,
  // 10 crystals every 2 s from a field within 2 tiles. With its price, on a
  // far field it out-earns a Heavy Harvester for each credit; beside the
  // base it does not (see extractor-payback.test.ts).
  extractor: { amount: 10, intervalTicks: 40, rangeTiles: 2 },
};
