import type Phaser from "phaser";
import type { GameState } from "@bac/shared";
import { raining } from "@bac/content";

const STREAKS = 140;

/**
 * Rain drawn over the battlefield in screen space while it rains: a cool tint
 * plus falling streaks. Presentation only; streak motion follows the
 * simulation tick, and reduced motion keeps just the tint.
 *
 * Rain is a global rule, so it always covers the whole battlefield viewport,
 * at any zoom. A scroll factor of 0 only removes camera scrolling; the camera
 * still zooms the layer around its origin and offsets it by its viewport
 * position. `render` undoes the zoom on the layer itself and draws in viewport
 * coordinates (0..width, 0..height), so Fit map, zooming and resizing never
 * shrink it to a central patch.
 */
export class RainOverlay {
  private readonly g: Phaser.GameObjects.Graphics;
  constructor(private readonly scene: Phaser.Scene) {
    this.g = scene.add.graphics().setScrollFactor(0).setDepth(20000);
  }

  render(state: Readonly<GameState>, time: number): void {
    const g = this.g;
    g.clear();
    if (!raining(state.tick)) return;
    const camera = this.scene.cameras.main;
    const { width, height, zoom } = camera;
    // A layer point q lands on screen at camera.x + origin + (p - origin) *
    // zoom, with p = position + q / zoom. Choosing this position makes it
    // camera.x + q: viewport pixels, whatever the zoom.
    const ox = width * camera.originX,
      oy = height * camera.originY;
    g.setScale(1 / zoom).setPosition(ox - ox / zoom, oy - oy / zoom);
    // Only the battlefield's viewport, not the canvas around it.
    g.fillStyle(0x1c2c3a, 0.22);
    g.fillRect(0, 0, width, height);
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    g.lineStyle(1, 0xcfe4ff, 0.35);
    for (let i = 0; i < STREAKS; i++) {
      // A fixed pseudo-random column and phase per streak.
      const seed = Math.imul(i + 1, 2654435761) >>> 0;
      const x = (seed % 1000) / 1000;
      const phase = ((seed >>> 10) % 1000) / 1000;
      const fall = (phase + time * 0.045) % 1;
      const sx = 5 + x * (width - 10) - fall * 30;
      const sy = fall * (height - 16);
      g.lineBetween(sx, sy, sx - 5, sy + 16);
    }
  }

  reset(): void {
    this.g.clear();
  }
}
