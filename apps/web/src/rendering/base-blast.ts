import type Phaser from "phaser";
import type { GameState } from "@bac/shared";
import { BASE_BLAST_RADIUS } from "@bac/content";
import { baseBlastProgress, chargingBaseBlasts } from "@bac/simulation";
import { WORLD_TO_SCREEN as scale } from "./metrics";

type Graphics = Phaser.GameObjects.Graphics;

/** How long the detonation's flash and shockwave last, in ticks. */
const DETONATION_TICKS = 24;
const RED = 0xe0402c;

/**
 * Draws each charging Base Blast as a red danger zone on the ground that
 * fills as it charges, so both players see it coming, and each detonation
 * as a flash and an expanding shockwave. With reduced motion the zone does
 * not pulse and the shockwave is a single fading ring.
 */
export function drawBaseBlasts(
  g: Graphics,
  ground: Graphics,
  state: GameState,
  time: number,
  reduced: boolean,
): void {
  const radius = BASE_BLAST_RADIUS * scale;
  for (const blast of chargingBaseBlasts(state)) {
    const hq = state.entities.find((e) => e.id === blast.headquartersId);
    if (!hq) continue;
    const x = hq.x * scale,
      y = hq.y * scale,
      progress = baseBlastProgress(state, blast),
      pulse = reduced ? 0.5 : 0.5 + 0.5 * Math.sin(time * 0.6);
    // The zone, darker as the charge fills.
    ground.fillStyle(RED, 0.1 + 0.12 * progress + 0.05 * pulse);
    ground.fillCircle(x, y, radius);
    // The edge, and the share of the charge as an arc around it.
    g.lineStyle(2, RED, 0.85);
    g.strokeCircle(x, y, radius);
    g.lineStyle(5, 0xffb199, 0.95);
    g.beginPath();
    g.arc(x, y, radius, -Math.PI / 2, -Math.PI / 2 + progress * Math.PI * 2);
    g.strokePath();
  }
  for (const event of state.events) {
    if (event.type !== "base-blast") continue;
    const age = state.tick - event.tick;
    if (age < 0 || age >= DETONATION_TICKS) continue;
    const x = event.to.x * scale,
      y = event.to.y * scale,
      progress = age / DETONATION_TICKS,
      fade = 1 - progress;
    g.fillStyle(0xfff0d0, 0.55 * fade * fade);
    g.fillCircle(x, y, radius * (reduced ? 1 : 0.4 + 0.6 * progress));
    g.lineStyle(reduced ? 3 : 6 * fade + 1, 0xffc27a, fade);
    g.strokeCircle(x, y, reduced ? radius : radius * (0.2 + 0.95 * progress));
  }
}
