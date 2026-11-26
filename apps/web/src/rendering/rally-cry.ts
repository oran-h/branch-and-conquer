import type Phaser from "phaser";
import type { GameState } from "@bac/shared";
import { RALLY_CRY_RADIUS } from "@bac/content";
import { rallied } from "@bac/simulation";
import { WORLD_TO_SCREEN as scale } from "./metrics";

const BURST_TICKS = 24;

/** Gold rings under rallied units and an expanding burst where a Commander rallied. */
export function drawRallyCry(
  g: Phaser.GameObjects.Graphics,
  state: Readonly<GameState>,
): void {
  g.lineStyle(2, 0xf2c94c, 0.85);
  for (const unit of state.entities)
    if (rallied(state, unit))
      g.strokeEllipse(unit.x * scale, unit.y * scale + 8, 34, 16);
  for (const event of state.events) {
    if (event.type !== "rally-cry") continue;
    const age = state.tick - event.tick;
    if (age >= BURST_TICKS) continue;
    const t = age / BURST_TICKS;
    g.lineStyle(3, 0xf2c94c, 1 - t);
    g.strokeCircle(
      event.to.x * scale,
      event.to.y * scale,
      RALLY_CRY_RADIUS * scale * t,
    );
  }
}
