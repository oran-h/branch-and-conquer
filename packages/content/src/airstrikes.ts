import type { AirstrikeFlight, PlayerId } from "@bac/shared";

export const AIRSTRIKE_COST = 150;
export const SCATTERED_AIRSTRIKE_COST = 225;
export const SCATTERED_AIRSTRIKE_SPAN = 7;
// Balanced so one strike leaves a full Sentinel (110) below half health and a
// wounded one dead, while a Turret (400) survives four strikes: see #201.
export const AIRSTRIKE_DAMAGE = 80;
const TICKS_PER_COLUMN = 6;
const FALL_TICKS = 10;

// Aircraft enter two columns outside the map and fly through the opposite edge.
export function aircraftColumn(
  owner: PlayerId,
  width: number,
  age: number,
): number {
  const column = -1.5 + age / TICKS_PER_COLUMN;
  return owner === 0 ? column : width - column;
}

export function airstrikeDuration(width: number): number {
  return (width + 3) * TICKS_PER_COLUMN;
}

export function airstrikeDrops(flight: AirstrikeFlight, width: number) {
  const drops = [];
  const direction = flight.owner === 0 ? 1 : -1;
  const targets =
    flight.targets ??
    [-1, 0, 1].map((offset) => ({
      tileX: flight.tileX + offset * direction,
      tileY: flight.tileY,
    }));
  for (const { tileX, tileY } of targets) {
    if (tileX < 0 || tileX >= width) continue;
    const distance = flight.owner === 0 ? tileX : width - 1 - tileX;
    const releaseAge = (distance + 2) * TICKS_PER_COLUMN;
    drops.push({
      tileX,
      tileY,
      releaseAge,
      impactAge: releaseAge + FALL_TICKS,
    });
  }
  return drops;
}

/**
 * Whether the plane had released this missile. An Iron Dome shoots before the
 * plane releases anything on the same tick, so a missile whose release age is
 * the age the plane was shot down was never released.
 */
export function missileReleased(
  flight: AirstrikeFlight,
  drop: { releaseAge: number },
): boolean {
  return flight.downedAge === undefined || drop.releaseAge < flight.downedAge;
}
