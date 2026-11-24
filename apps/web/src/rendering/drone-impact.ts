import type { GameObjects } from "phaser";

/** A direct impact flashes at its target. Small marks identify actual secondary hits. */
export function drawDroneImpact(
  graphics: Pick<
    GameObjects.Graphics,
    "lineStyle" | "strokeCircle" | "fillStyle" | "fillCircle"
  >,
  kind: "drone-impact" | "drone-splash-hit",
  x: number,
  y: number,
  age: number,
  reducedMotion: boolean,
): void {
  const direct = kind === "drone-impact";
  const lifetime = direct ? 12 : 8;
  if (age < 0 || age >= lifetime) return;
  const fade = 1 - age / lifetime;
  const radius =
    (direct ? 6 : 3) + (reducedMotion ? 0 : age * (direct ? 1.25 : 0.7));
  graphics.lineStyle(direct ? 2.5 : 1.5, direct ? 0xffb86c : 0xffdd9a, fade);
  graphics.strokeCircle(x, y, radius);
  if (direct && age < 4) {
    graphics.fillStyle(0xfff2c8, fade);
    graphics.fillCircle(x, y, 4);
  }
}
