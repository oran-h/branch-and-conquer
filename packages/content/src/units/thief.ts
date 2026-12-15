import type { UnitDefinition } from "@bac/shared";

/**
 * A Thief (#830) takes this share of the victim's credits, rounded down...
 */
export const THIEF_STEAL_PERCENT = 40;
/** ...but never more than this many credits in one theft. */
export const THIEF_STEAL_CAP = 400;

/**
 * Credits one Thief takes from a victim holding `credits`: 40% rounded down,
 * at most 400. Integer only, and never more than the victim has.
 */
export function thiefTake(credits: number): number {
  if (credits <= 0) return 0;
  return Math.min(
    THIEF_STEAL_CAP,
    Math.floor((credits * THIEF_STEAL_PERCENT) / 100),
  );
}

// An unarmed Thief (#830): cheap and fragile, it slips into a completed enemy
// Refinery and is used up taking part of that player's credits. It is a
// separate unit and order from the Engineer's capture, so capture rules stay
// as they are. Values are starting points for balance feedback.
export const thiefDefinition: UnitDefinition = {
  name: "Thief",
  description: "Unarmed; steals credits from an enemy Refinery",
  category: "unit",
  behavior: "infiltrate",
  health: 50,
  cost: 150,
  buildTicks: 160,
  movement: { speed: 75 },
  radius: 185,
  vision: 3000,
  shield: 0,
  armor: "light",
};
