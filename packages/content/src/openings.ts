import type { OpeningKind, UnitKind } from "@bac/shared";
import { DEFINITIONS } from "./units";

interface OpeningDefinition {
  readonly name: string;
  readonly description: string;
  readonly units: readonly UnitKind[];
}

export const OPENINGS: Readonly<Record<OpeningKind, OpeningDefinition>> = {
  standard: {
    name: "Standard",
    description: "Flexible infantry opening with more credits in reserve.",
    units: ["harvester", "soldier", "soldier", "soldier"],
  },
  economy: {
    name: "Economy",
    description: "Two Harvesters earn sooner. One Sentinel guards them.",
    units: ["harvester", "harvester", "soldier"],
  },
  "armored-defense": {
    name: "Armored Defense",
    description: "An early Tank holds ground, with fewer credits to reinforce.",
    units: ["harvester", "soldier", "tank"],
  },
};

/** The unchanged Standard start defines the common asset budget. HQs are shared. */
export const OPENING_BUDGET =
  360 +
  OPENINGS.standard.units.reduce(
    (sum, kind) => sum + DEFINITIONS[kind].cost,
    0,
  );

/** Opening assets use definition prices; later purchases use live production prices. */
export function openingCredits(kind: OpeningKind): number {
  return (
    OPENING_BUDGET -
    OPENINGS[kind].units.reduce((sum, unit) => sum + DEFINITIONS[unit].cost, 0)
  );
}
