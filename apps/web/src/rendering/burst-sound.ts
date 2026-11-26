/**
 * Whether a shot fired on `tick` by a weapon that reloads every `cooldown`
 * ticks plays its sound, when only one shot in `every` should (#253). Steady
 * fire is a sequence of shots `cooldown` ticks apart, so counting shots from
 * the tick keeps one sound per `every` shots, the same in every replay.
 * Presentation only: it never changes what the simulation does.
 */
export function burstSound(
  tick: number,
  cooldown: number,
  every: number | undefined,
): boolean {
  if (!every || every <= 1 || cooldown < 1) return true;
  return Math.floor(tick / cooldown) % every === 0;
}
