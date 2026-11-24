import type Phaser from "phaser";
import type { Point } from "@bac/shared";
import { TEAM_SHOT } from "./team-shot";

/** Ticks the cosmetic throw trail stays on screen. */
const THROW = 4;
/** Ticks the burst and its blast ring stay on screen. */
const BURST = 14;

/**
 * A grenade burst for a shot that has already resolved. Damage lands on the
 * firing tick, so the burst starts on that same tick (age 0) at the target:
 * a grenade is never shown in flight after its damage was applied. A short
 * arc from the thrower appears at the same moment and fades quickly, as a
 * flourish that shows who threw it. The blast ring is drawn at the real blast
 * radius (`blastRadius`, in screen pixels), so players can see which units it
 * reached. With reduced motion the arc is skipped and the ring is static.
 */
export function drawGrenadeShot(
  g: Phaser.GameObjects.Graphics,
  from: Point,
  to: Point,
  age: number,
  blastRadius: number,
  owner: 0 | 1,
  reduced: boolean,
): void {
  if (age < 0 || age >= BURST) return;
  const team = TEAM_SHOT[owner];
  const progress = age / BURST,
    fade = 1 - progress;

  if (reduced) {
    g.lineStyle(2, team, 0.8 * fade);
    g.strokeCircle(to.x, to.y, blastRadius);
    g.fillStyle(0xffc36b, 0.35 * fade);
    g.fillCircle(to.x, to.y, blastRadius * 0.5);
    return;
  }

  if (age < THROW) {
    // The whole lobbed path at once, fading out: a flourish, not a flight.
    const trail = 1 - age / THROW;
    const lift = Math.min(60, Math.hypot(to.x - from.x, to.y - from.y) / 2.5);
    g.lineStyle(2, team, 0.75 * trail);
    g.beginPath();
    g.moveTo(from.x, from.y);
    for (let i = 1; i <= 12; i++) {
      const t = i / 12;
      g.lineTo(
        from.x + (to.x - from.x) * t,
        from.y + (to.y - from.y) * t - lift * 4 * t * (1 - t),
      );
    }
    g.strokePath();
  }

  // Flash, smoke and a ring that reaches the actual blast radius at once.
  g.fillStyle(0xffe2a0, 0.9 * fade);
  g.fillCircle(
    to.x,
    to.y,
    6 + blastRadius * 0.35 * Math.min(1, 0.5 + progress),
  );
  g.fillStyle(0x3a3a30, 0.45 * fade);
  g.fillCircle(to.x, to.y, blastRadius * 0.55 * Math.min(1, 0.4 + progress));
  g.lineStyle(2, team, 0.75 * fade);
  g.strokeCircle(to.x, to.y, blastRadius);
}
