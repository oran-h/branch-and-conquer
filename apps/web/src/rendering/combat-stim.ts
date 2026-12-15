import type Phaser from "phaser";
import { PRESENTATION } from "../art/presentation";
import type { BattleEvent, Entity, GameState } from "@bac/shared";
import { isStimmed } from "@bac/simulation";

/** Combat Stim (#349) presentation: glow, activation shockwave, button and badge. */

const AMBER = 0xffb347;
const AMBER_CORE = 0xfff1c9;
export const STIM_AMBER = AMBER;
/** The activation shockwave lasts this many ticks. */
export const STIM_BURST_TICKS = 11;

/**
 * A soft amber glow on the ground under a boosted unit, gently pulsing, still
 * with reduced motion. Drawn for any boosted unit the player can see.
 */
export function drawStimGlow(
  ground: Phaser.GameObjects.Graphics,
  state: Readonly<GameState>,
  entity: Entity,
  x: number,
  ringY: number,
  time: number,
  reduced: boolean,
): void {
  if (!isStimmed(state, entity)) return;
  const radius = PRESENTATION[entity.kind].selectionRadius;
  const pulse = reduced ? 0.5 : 0.5 + 0.5 * Math.sin(time * 0.35 + entity.id);
  ground.fillStyle(AMBER, 0.16 + 0.12 * pulse);
  ground.fillEllipse(x, ringY, radius * 2.8, radius * 1.25);
  ground.fillStyle(AMBER, 0.2 + 0.12 * pulse);
  ground.fillEllipse(x, ringY, radius * 1.9, radius * 0.85);
}

/**
 * The activation burst: the unit flashes bright and an amber ring bursts out
 * from under it, for `STIM_BURST_TICKS`. With reduced motion, a still ring.
 */
export function drawStimBurst(
  g: Phaser.GameObjects.Graphics,
  event: BattleEvent,
  x: number,
  y: number,
  age: number,
  reduced: boolean,
): void {
  if (age < 0 || age >= STIM_BURST_TICKS) return;
  const t = age / STIM_BURST_TICKS,
    fade = 1 - t;
  if (reduced) {
    g.lineStyle(3, AMBER, fade);
    g.strokeEllipse(x, y, 40, 18);
    return;
  }
  g.lineStyle(3, AMBER, fade);
  g.strokeEllipse(x, y, 32 + 52 * t, 15 + 24 * t);
  if (age < 6) {
    g.fillStyle(AMBER_CORE, 0.9 * (1 - age / 6));
    g.fillCircle(x, y - 14, 12);
  }
  void event;
}
