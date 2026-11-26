/**
 * Contested supply drops: a crate lands on a neutral site at a fixed rhythm
 * and pays the side that holds it alone for long enough. All durations are
 * simulation ticks (20 per second); `radius` is in world units.
 */
export interface SupplyDropRules {
  /** Tick on which the first crate lands (0:30). */
  firstLandTick: number;
  /** Ticks between consecutive landings (90 s). */
  intervalTicks: number;
  /** Ticks between the announcement and the landing (15 s). */
  noticeTicks: number;
  /** Ticks a landed crate stays before it expires unclaimed (45 s). */
  lifetimeTicks: number;
  /** Consecutive ticks one side must hold the crate alone (5 s). */
  captureTicks: number;
  /** Capture radius around the site's tile centre (1.5 tiles). */
  radius: number;
  /** Credits paid to the capturing side. */
  reward: number;
}

export const SUPPLY_DROP: Readonly<SupplyDropRules> = Object.freeze({
  firstLandTick: 600,
  intervalTicks: 1800,
  noticeTicks: 300,
  lifetimeTicks: 900,
  captureTicks: 100,
  radius: 1500,
  reward: 250,
});

/**
 * Healing crates (#421): every `every`-th crate, counting from the first,
 * heals instead of paying credits. On capture, each living combat unit of
 * the capturing side within `radius` world units of the crate's tile centre
 * gains `amount` health once, up to its maximum. Buildings and Harvesters
 * are not healed.
 */
export interface HealingCrateRules {
  /** The 2nd, 4th, 6th... crate heals; the first one lands at 2:00. */
  every: number;
  /** Health restored to each unit (a Sentinel has 110, a Tank 450). */
  amount: number;
  /** Healing radius around the site's tile centre (3 tiles, twice the capture ring). */
  radius: number;
}

export const HEALING_CRATE: Readonly<HealingCrateRules> = Object.freeze({
  every: 2,
  amount: 60,
  radius: 3000,
});
