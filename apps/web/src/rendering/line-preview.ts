import type Phaser from "phaser";
import type { GameState } from "@bac/shared";
import { computeLineDeploymentSlots } from "@bac/simulation";
import type { LinePreviewState } from "../input/line-deploy";
import { WORLD_TO_SCREEN as scale } from "./metrics";

/**
 * Renders the live tactical line deployment preview strictly from the
 * player-observed state (no FoW leakage).
 */
export function drawLineDeploymentPreview(
  g: Phaser.GameObjects.Graphics,
  state: GameState,
  preview: LinePreviewState,
  reduced: boolean,
): void {
  const sx = preview.start.x * scale;
  const sy = preview.start.y * scale;
  const ex = preview.end.x * scale;
  const ey = preview.end.y * scale;

  const baseColor = preview.attackMove ? 0xf4976c : 0xbad787;
  const pulse = reduced ? 0.85 : 0.72 + 0.18 * Math.sin(state.tick * 0.25);

  // Main formation guide segment
  g.lineStyle(2, baseColor, 0.75);
  g.lineBetween(sx, sy, ex, ey);

  // Start and end anchor ticks
  g.lineStyle(1.5, baseColor, 0.9);
  g.strokeCircle(sx, sy, 4.5);
  g.strokeCircle(ex, ey, 4.5);

  const slots = computeLineDeploymentSlots(
    state,
    preview.units,
    preview.start,
    preview.end,
  );

  for (const slot of slots) {
    const dx = slot.destination.x * scale;
    const dy = slot.destination.y * scale;
    const ix = slot.ideal.x * scale;
    const iy = slot.ideal.y * scale;

    if (slot.status === "blocked") {
      // Muted red cross on ideal position when no valid tile could be found
      g.lineStyle(1.75, 0xf0786c, 0.85);
      g.lineBetween(ix - 4, iy - 4, ix + 4, iy + 4);
      g.lineBetween(ix - 4, iy + 4, ix + 4, iy - 4);
      continue;
    }

    if (slot.status === "snapped") {
      // Amber stem showing obstacle avoidance from ideal to snapped legal tile
      g.lineStyle(1, 0xf2c230, 0.55);
      g.lineBetween(ix, iy, dx, dy);
      g.fillStyle(0xf2c230, 0.25);
      g.fillCircle(dx, dy, 6.5);
      g.lineStyle(1.5, 0xf2c230, pulse);
      g.strokeCircle(dx, dy, 5.5);
      g.fillStyle(0xf2c230, 0.95);
      g.fillCircle(dx, dy, 2.5);
      continue;
    }

    // Valid slot
    g.fillStyle(baseColor, 0.22);
    g.fillCircle(dx, dy, 6);
    g.lineStyle(1.5, baseColor, pulse);
    g.strokeCircle(dx, dy, 5);
    g.fillStyle(baseColor, 0.95);
    g.fillCircle(dx, dy, 2.25);
  }
}
