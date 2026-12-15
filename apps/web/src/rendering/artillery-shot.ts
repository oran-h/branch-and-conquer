import type Phaser from "phaser";
import type { PlayerId, Point } from "@bac/shared";
import { TEAM_SHOT } from "./team-shot";

/** A stylized path and impact for a shot that has already resolved. */
export function drawArtilleryShot(
  g: Phaser.GameObjects.Graphics,
  from: Point,
  to: Point,
  age: number,
  reduced: boolean,
  owner: PlayerId,
): void {
  const lifetime = 20;
  if (age < 0 || age >= lifetime) return;
  const p = age / lifetime;
  const fade = 1 - p;

  if (!reduced) {
    // Lift the trace just enough to read as a shell arc at battlefield scale.
    const lift = Math.min(90, Math.hypot(to.x - from.x, to.y - from.y) / 4);
    g.lineStyle(5, 0x3b3a34, fade * 0.6);
    g.beginPath();
    g.moveTo(from.x, from.y);
    for (let i = 1; i <= 16; i++) {
      const t = i / 16;
      g.lineTo(
        from.x + (to.x - from.x) * t,
        from.y + (to.y - from.y) * t - lift * 4 * t * (1 - t),
      );
    }
    g.strokePath();
    // The shell arc in the firing side's colour (#493).
    g.lineStyle(2.5, TEAM_SHOT[owner], fade * 0.9);
    g.strokePath();
    g.fillStyle(0xffcb76, fade);
    g.fillCircle(from.x, from.y, 6);
  }

  g.fillStyle(0xffb358, fade * 0.6);
  g.fillCircle(to.x, to.y, reduced ? 12 : 10 + 15 * p);
  g.lineStyle(3, 0xffda98, fade);
  g.strokeCircle(to.x, to.y, reduced ? 16 : 13 + 25 * p);
}
