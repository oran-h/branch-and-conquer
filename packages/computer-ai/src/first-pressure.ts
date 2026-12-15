import type { GameState, PlayerId } from "@bac/shared";

/** Normal difficulty's unseeded first-pressure tick (50 seconds). */
export const FIRST_PRESSURE = 1000;

/**
 * Ticks by which the opponent's first pressure may move earlier or later.
 * Four seconds at 20 ticks per second. The largest positive variant stays
 * below the 100-tick gap between Hard's 1700 first attack and Normal's 1800
 * first wave, with a 20-tick margin, so Hard always presses first (issue #344).
 */
export const FIRST_PRESSURE_OFFSETS = [-80, 0, 80] as const;

/**
 * Dedicated salt for this draw: supply-drop sites hash their crate pairs from
 * zero, so their second and third site use `mix(seed, 0)`. Using our own salt
 * keeps the pressure choice independent of where crates land. The result is
 * still stable across platforms and reads no mutable state: `randomState`
 * stays an untouched field and snapshots need no new data.
 */
const FIRST_PRESSURE_SALT = 0x4650_5253;

function mix(seed: number, pair: number): number {
  let h = (seed ^ Math.imul(pair + 1, 0x9e3779b9)) >>> 0;
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/**
 * The variant for one owner. The hash picks a member of a mirrored pair from
 * the seed; the owner selects that member or its reflection, just as later
 * supply crates hash a pair and then take its half-turn mirror. Swapping the
 * owner therefore gives the mirrored offset, not a fresh independent draw,
 * and neither owner's actions can advance the other's choice.
 */
export function firstPressureOffset(seed: number, owner: PlayerId): number {
  const index =
    mix(seed >>> 0, FIRST_PRESSURE_SALT) % FIRST_PRESSURE_OFFSETS.length;
  const variant =
    owner === 0 ? index : FIRST_PRESSURE_OFFSETS.length - 1 - index;
  return FIRST_PRESSURE_OFFSETS[variant]!;
}

/**
 * The first-pressure tick for this owner in this match. `baseTick` is Normal's
 * `FIRST_PRESSURE` or Hard's `firstAttackTick`; only this first tick moves,
 * with no new state and no shared random stream.
 */
export function firstPressureTick(
  state: Readonly<GameState>,
  owner: PlayerId,
  baseTick: number,
): number {
  return Math.max(0, baseTick + firstPressureOffset(state.seed, owner));
}
