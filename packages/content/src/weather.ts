/** Clear weather lasts this long before each rain shower (2 min 30 s). */
export const CLEAR_TICKS = 3000;
/** Each rain shower lasts this long (45 s). */
export const RAIN_TICKS = 900;
/** Ground units move at this percentage of their speed while it rains. */
export const RAIN_SPEED_PERCENT = 75;

/**
 * Whether it rains on `tick`. The weather follows a fixed cycle derived from
 * the tick (clear, then rain, repeating), so it needs no state and is the
 * same for both players, in replays and after restoring a snapshot.
 */
export function raining(tick: number): boolean {
  return tick % (CLEAR_TICKS + RAIN_TICKS) >= CLEAR_TICKS;
}

/** Ticks until the weather next changes (rain starts or stops). */
export function ticksUntilWeatherChange(tick: number): number {
  const phase = tick % (CLEAR_TICKS + RAIN_TICKS);
  return phase < CLEAR_TICKS
    ? CLEAR_TICKS - phase
    : CLEAR_TICKS + RAIN_TICKS - phase;
}
