/**
 * Veterancy: a combat unit that scores kills and survives ranks up and deals
 * more damage. The rank is derived from the unit's kill count, never stored
 * separately, so it stays deterministic and adds no state beyond the count.
 * Only mobile units earn and benefit from it; buildings and the headquarters
 * do not, so static defences never snowball.
 */

/** Kills a unit needs to reach Veteran, then Elite. */
export const VETERAN_KILLS = 2;
export const ELITE_KILLS = 5;

export type VeterancyRank = "recruit" | "veteran" | "elite";

/** The rank a unit with `kills` confirmed kills has reached. */
export function veterancyRank(kills: number): VeterancyRank {
  if (kills >= ELITE_KILLS) return "elite";
  if (kills >= VETERAN_KILLS) return "veteran";
  return "recruit";
}

/**
 * Percent of its base damage a unit with `kills` kills deals: 100 for a
 * recruit (unchanged), more for a veteran and an elite.
 */
export function veterancyDamagePercent(kills: number): number {
  switch (veterancyRank(kills)) {
    case "elite":
      return 150;
    case "veteran":
      return 125;
    default:
      return 100;
  }
}
