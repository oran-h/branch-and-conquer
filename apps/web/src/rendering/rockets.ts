import type Phaser from "phaser";
import type { PlayerId } from "@bac/shared";
import { TEAM_SHOT } from "./team-shot";

/** A rocket flies from its pod to the target over this many ticks. */
export const ROCKET_FLIGHT_TICKS = 8;
/** The explosion where it lands lasts this long. */
export const ROCKET_BLAST_TICKS = 14;
/** A splash victim's smaller blast. */
export const SPLASH_BLAST_TICKS = 10;
/** The falling wreck's explosion when it hits the ground. */
export const WRECK_BLAST_TICKS = 26;

type Graphics = Pick<
  Phaser.GameObjects.Graphics,
  | "lineStyle"
  | "lineBetween"
  | "fillStyle"
  | "fillCircle"
  | "strokeCircle"
  | "strokeEllipse"
>;

/**
 * A pair of rockets from the helicopter's two pods (#328): each a bright motor
 * flame with a grey smoke trail that stays behind it, curving slightly apart
 * and back together on the target. The damage was dealt on the shot's tick;
 * this is its presentation, like every tracer.
 */
export function drawRocketShot(
  g: Graphics,
  from: { x: number; y: number },
  to: { x: number; y: number },
  age: number,
  reduced: boolean,
  owner: PlayerId,
): void {
  if (age < 0 || age >= ROCKET_FLIGHT_TICKS + 6) return;
  // Smoke in the firing side's colour (#493); the motor flame stays fire.
  const team = TEAM_SHOT[owner];
  const dx = to.x - from.x,
    dy = to.y - from.y;
  const length = Math.hypot(dx, dy) || 1;
  // Perpendicular, for the two pods on the stub wings.
  const nx = -dy / length,
    ny = dx / length;
  for (const side of [-1, 1]) {
    const start = { x: from.x + nx * side * 9, y: from.y + ny * side * 9 };
    const at = (t: number) => {
      // A slight outward bow that closes on the target.
      const bow = Math.sin(Math.PI * t) * 6 * side;
      return {
        x: start.x + (to.x - start.x) * t + nx * bow,
        y: start.y + (to.y - start.y) * t + ny * bow,
      };
    };
    const head = Math.min(1, age / ROCKET_FLIGHT_TICKS);
    if (reduced) {
      if (age < ROCKET_FLIGHT_TICKS) {
        g.lineStyle(2, team, 1 - head);
        g.lineBetween(start.x, start.y, to.x, to.y);
      }
      continue;
    }
    // The smoke trail lingers and fades after the rocket has landed.
    const fade =
      age < ROCKET_FLIGHT_TICKS ? 1 : 1 - (age - ROCKET_FLIGHT_TICKS) / 6;
    for (let i = 0; i < 8; i++) {
      const t0 = (head * i) / 8,
        t1 = (head * (i + 1)) / 8;
      const p0 = at(t0),
        p1 = at(t1);
      // Older smoke (near the pod) is wider and fainter than fresh smoke.
      g.lineStyle(2 + (8 - i) * 0.45, team, (0.3 + 0.06 * i) * fade);
      g.lineBetween(p0.x, p0.y, p1.x, p1.y);
    }
    if (age < ROCKET_FLIGHT_TICKS) {
      const p = at(head);
      g.fillStyle(0xff8a3a, 0.9);
      g.fillCircle(p.x, p.y, 3.2);
      g.fillStyle(0xfff3c4, 1);
      g.fillCircle(p.x, p.y, 1.6);
    }
  }
  // Launch flash at both pods.
  if (age < 2) {
    g.fillStyle(0xffe5aa, (2 - age) / 2);
    for (const side of [-1, 1])
      g.fillCircle(from.x + nx * side * 9, from.y + ny * side * 9, 4);
  }
}

/**
 * An explosion: a fireball that swells and darkens to smoke, a shockwave ring
 * on the ground and a few flying fragments. `size` scales it (1 for a rocket).
 * Fragment directions come from `seed`, not randomness, so it is the same on
 * every frame and in every replay.
 */
export function drawBlast(
  g: Graphics,
  x: number,
  y: number,
  age: number,
  lifetime: number,
  size: number,
  seed: number,
  reduced: boolean,
): void {
  if (age < 0 || age >= lifetime) return;
  const p = age / lifetime;
  const fade = 1 - p;
  if (reduced) {
    g.fillStyle(0xffb35c, 0.7 * fade);
    g.fillCircle(x, y, 10 * size);
    return;
  }
  // Shockwave on the ground.
  g.lineStyle(2 * size, 0xffe2a8, 0.7 * fade);
  g.strokeEllipse(x, y, (14 + p * 46) * size, (6 + p * 20) * size);
  // Fireball: a white-hot core early on, then orange, then smoke.
  const r = (6 + Math.sqrt(p) * 12) * size;
  g.fillStyle(0x2d2925, 0.5 * fade);
  g.fillCircle(x, y - p * 8 * size, r * 1.1);
  g.fillStyle(0xff6a24, 0.85 * (1 - p * 1.2));
  g.fillCircle(x, y - p * 4 * size, r * 0.85);
  if (p < 0.45) {
    g.fillStyle(0xffe9b0, 1 - p / 0.45);
    g.fillCircle(x, y, r * 0.45);
  }
  // Fragments flying out and falling.
  for (let i = 0; i < 6; i++) {
    const a = seed * 1.31 + i * ((Math.PI * 2) / 6);
    const d = (4 + p * 26) * size;
    g.fillStyle(0x3b3128, fade);
    g.fillCircle(
      x + Math.cos(a) * d,
      y + Math.sin(a) * d * 0.55 - Math.sin(Math.PI * p) * 10 * size,
      Math.max(0.8, 2 * size * fade),
    );
  }
}
