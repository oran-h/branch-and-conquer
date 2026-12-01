import type { UnitDefinition } from "@bac/shared";

/** Unarmed engineering vehicle that deploys destructible floating bridges over water. */
export const pontoonBridgelayerDefinition: UnitDefinition = {
  name: "Pontoon Bridgelayer",
  description:
    "Deploys temporary floating bridges across narrow water channels",
  category: "unit",
  behavior: "bridge",
  health: 240,
  cost: 160,
  buildTicks: 140,
  movement: { speed: 65 },
  radius: 295,
  vision: 4000,
  shield: 0,
  armor: "heavy",
};
