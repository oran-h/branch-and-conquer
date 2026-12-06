import type Phaser from "phaser";
import { TICKS_PER_SECOND, type GameState, type Point } from "@bac/shared";
import { WORLD_TO_SCREEN } from "./metrics";

/** A pin drawn in the last frame, for browser tests (#423). */
export interface DrawnPin {
  id: number;
  label: string;
}

let lastDrawn: DrawnPin[] = [];

/** The pinned units drawn with their marker in the last rendered frame. */
export function drawnPins(): readonly DrawnPin[] {
  return lastDrawn;
}

/** "PINNED 3s": whole seconds left, rounded up, never 0 while pinned. */
export function pinLabel(ticksLeft: number): string {
  return `PINNED ${Math.ceil(ticksLeft / TICKS_PER_SECOND)}s`;
}

/**
 * Marks every unit an Attack Dog has pinned (#423): a red ring at its feet,
 * a pin glyph above it and a readable countdown, so the state never rests on
 * colour alone.
 */
export class PinOverlay {
  private readonly labels = new Map<number, Phaser.GameObjects.Text>();
  constructor(private readonly scene: Phaser.Scene) {}

  render(
    state: GameState,
    previous: ReadonlyMap<number, Point>,
    blend: number,
    g: Phaser.GameObjects.Graphics,
  ): void {
    const pixel = 1 / this.scene.cameras.main.zoom;
    const live = new Set<number>();
    const drawn: DrawnPin[] = [];
    for (const entity of state.entities) {
      const left = (entity.pinnedUntil ?? 0) - state.tick;
      if (left <= 0 || entity.health <= 0) continue;
      live.add(entity.id);
      const start = previous.get(entity.id) ?? entity;
      const x = (start.x + (entity.x - start.x) * blend) * WORLD_TO_SCREEN;
      const y = (start.y + (entity.y - start.y) * blend) * WORLD_TO_SCREEN;
      g.lineStyle(2 * pixel, 0xe2483c, 0.95);
      g.strokeEllipse(x, y, 26, 11);
      // The pin glyph: a round head on a short needle.
      const top = y - 34;
      g.lineStyle(2 * pixel, 0x1b1f1d, 1);
      g.lineBetween(x, top, x, top + 9);
      g.fillStyle(0xe2483c, 1);
      g.fillCircle(x, top, 4);
      const text = pinLabel(left);
      let label = this.labels.get(entity.id);
      if (!label) {
        label = this.scene.add
          .text(0, 0, text, {
            fontFamily: "Menlo, Consolas, monospace",
            fontSize: "11px",
            fontStyle: "bold",
            color: "#ffffff",
            backgroundColor: "#7d1d16cc",
            padding: { x: 3, y: 1 },
          })
          .setOrigin(0.5, 1)
          .setDepth(1_000_000);
        this.labels.set(entity.id, label);
      }
      if (label.text !== text) label.setText(text);
      label
        .setPosition(x, top - 6 * pixel)
        .setScale(pixel)
        .setVisible(true);
      drawn.push({ id: entity.id, label: text });
    }
    for (const [id, label] of this.labels)
      if (!live.has(id)) {
        label.destroy();
        this.labels.delete(id);
      }
    lastDrawn = drawn;
  }

  reset(): void {
    for (const label of this.labels.values()) label.destroy();
    this.labels.clear();
    lastDrawn = [];
  }
}
