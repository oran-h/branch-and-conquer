import type Phaser from "phaser";
import type { PlayerId, Point } from "@bac/shared";
import { TEAM_SHOT } from "./team-shot";

/**
 * Ticks the missile takes to reach its target. Damage lands on the firing
 * tick, so the flight is a short cosmetic flourish (0.15 s), not something a
 * target could appear to dodge.
 */
export const ROCKET_FLIGHT = 3;
/** Ticks a puff of the smoke trail lingers after the missile passes. */
const TRAIL = 14;
/** Ticks the impact burst stays on screen after the missile arrives. */
const IMPACT = 10;
/** Puffs of smoke left along the whole path. */
const PUFFS = 12;
/** Screen pixels above the soldier's feet where the launcher sits. */
export const ROCKET_LAUNCH_HEIGHT = 22;
/** Ticks after firing during which a rocket shot draws anything. */
export const ROCKET_LIFETIME = ROCKET_FLIGHT + Math.max(TRAIL, IMPACT);

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/**
 * A missile for a shot that has already resolved. `time` is the ticks since
 * the shot was first drawn, fractional between ticks so the flight is smooth.
 * The missile, with a flame at its tail, flies from the launcher (`from`) to
 * the target (`to`) in `ROCKET_FLIGHT` ticks, leaving puffs of smoke that
 * swell and fade; a backblast flashes at the launcher, and the impact burst
 * starts when the missile arrives. With reduced motion nothing moves: a
 * static smoke line and a burst that does not grow, from the first tick.
 */
export function drawRocketShot(
  g: Phaser.GameObjects.Graphics,
  from: Point,
  to: Point,
  time: number,
  reduced: boolean,
  owner: PlayerId,
): void {
  if (time < 0 || time >= ROCKET_LIFETIME) return;
  // The smoke trail and the missile's band carry the firing side's colour
  // (#493); the flame and the impact keep their fire colours.
  const team = TEAM_SHOT[owner];
  if (reduced) {
    if (time >= Math.max(TRAIL, IMPACT)) return;
    const fade = 1 - time / Math.max(TRAIL, IMPACT);
    g.lineStyle(3, team, 0.6 * fade);
    g.lineBetween(from.x, from.y, to.x, to.y);
    g.fillStyle(0xff9a4a, 0.85 * fade);
    g.fillCircle(to.x, to.y, 9);
    return;
  }
  const flown = Math.min(1, time / ROCKET_FLIGHT);
  // Smoke: a puff left at each point the missile has passed, older (and so
  // larger and fainter) the nearer it is to the launcher.
  for (let i = 0; i < PUFFS; i++) {
    const along = i / PUFFS;
    if (along > flown) break;
    const age = time - along * ROCKET_FLIGHT;
    if (age >= TRAIL) continue;
    const fade = 1 - age / TRAIL;
    g.fillStyle(team, 0.6 * fade);
    g.fillCircle(
      lerp(from.x, to.x, along),
      lerp(from.y, to.y, along) - age * 0.4,
      3 + age * 0.55,
    );
  }
  // Backblast at the launcher.
  if (time < 2) {
    g.fillStyle(0xffc070, 0.8 * (1 - time / 2));
    g.fillCircle(from.x, from.y, 5 + time * 2);
  }
  // The missile itself: a dark body pointing at the target, a flame behind.
  if (time < ROCKET_FLIGHT) {
    const length = Math.hypot(to.x - from.x, to.y - from.y) || 1,
      ux = (to.x - from.x) / length,
      uy = (to.y - from.y) / length,
      x = lerp(from.x, to.x, flown),
      y = lerp(from.y, to.y, flown);
    g.fillStyle(0xffb347, 0.9);
    g.fillCircle(x - ux * 9, y - uy * 9, 5);
    g.fillStyle(0xfff1b8, 1);
    g.fillCircle(x - ux * 8, y - uy * 8, 2.6);
    g.lineStyle(5, 0x2f332c, 1);
    g.lineBetween(x - ux * 7, y - uy * 7, x + ux * 6, y + uy * 6);
    g.lineStyle(2, team, 1);
    g.lineBetween(x - ux * 5, y - uy * 5, x + ux * 4, y + uy * 4);
    return;
  }
  // Impact, once the missile arrives.
  const age = time - ROCKET_FLIGHT;
  if (age < IMPACT) {
    const fade = 1 - age / IMPACT;
    g.fillStyle(0xff9a4a, 0.85 * fade);
    g.fillCircle(to.x, to.y, 6 + age * 1.4);
    g.lineStyle(2, 0xffe0a8, fade);
    g.strokeCircle(to.x, to.y, 9 + age * 1.8);
  }
}
