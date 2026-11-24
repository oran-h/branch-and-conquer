import type Phaser from "phaser";
import type { GameState } from "@bac/shared";
import { HEALTH_DIGITS_FONT, HEALTH_GLYPH_ADVANCE_PX } from "./HealthOverlay";
import { TILE_PIXELS, WORLD_TO_SCREEN } from "./metrics";

const SCORCH = 0x1c1712;
const STEEL = 0x737a82;
const STEEL_DARK = 0x2c3035;
const SHARD = 0xb9e46e;
const SHARD_EDGE = 0x3f5a22;
/** The label's frame: amber, unlike any crystal field, health or team colour. */
export const SALVAGE_AMBER = 0xd9a441;

/** Wreck plates around a pile's centre, in tiles: a bent hull and a loose panel. */
const PLATES = [
  [-0.32, -0.08, 0.05, -0.2, 0.22, 0.02, -0.12, 0.16],
  [0.08, 0.1, 0.34, 0.04, 0.3, 0.22, 0.06, 0.24],
] as const;
/** Crystal shards spilled from the hold, in tiles: [x, y, size]. */
const SHARDS = [
  [-0.14, -0.22, 0.1],
  [0.18, -0.12, 0.08],
  [-0.3, 0.12, 0.07],
  [0.02, 0.02, 0.09],
] as const;

/**
 * A salvage pile on the ground: a scorch mark, the wreck's plates and a few
 * spilled crystal shards. Its shape differs from a crystal field's standing
 * crystals, so a pile is not mistaken for a field. Drawn under units.
 */
export function drawSalvagePile(
  g: Phaser.GameObjects.Graphics,
  x: number,
  y: number,
): void {
  const t = TILE_PIXELS;
  g.fillStyle(SCORCH, 0.55);
  g.fillEllipse(x, y + 0.06 * t, 0.95 * t, 0.5 * t);
  for (const plate of PLATES) {
    // A closed path, as the other renderers draw their shapes.
    g.fillStyle(STEEL, 1);
    g.lineStyle(1.5, STEEL_DARK, 1);
    g.beginPath();
    g.moveTo(x + plate[0] * t, y + plate[1] * t);
    for (let i = 2; i < plate.length; i += 2)
      g.lineTo(x + plate[i]! * t, y + plate[i + 1]! * t);
    g.closePath();
    g.fillPath();
    g.strokePath();
  }
  for (const [dx, dy, size] of SHARDS) {
    const cx = x + dx * t,
      cy = y + dy * t,
      s = size * t;
    g.fillStyle(SHARD, 1);
    g.fillTriangle(
      cx,
      cy - s,
      cx + s * 0.6,
      cy + s * 0.5,
      cx - s * 0.6,
      cy + s * 0.5,
    );
    g.lineStyle(1, SHARD_EDGE, 1);
    g.strokeTriangle(
      cx,
      cy - s,
      cx + s * 0.6,
      cy + s * 0.5,
      cx - s * 0.6,
      cy + s * 0.5,
    );
  }
}

/**
 * Draws every salvage pile in the drawn (observed) state with its remaining
 * crystals as a number above it, so a hidden pile is never drawn (#136).
 * The number uses the headquarters health labels' screen-sized digits.
 */
export class SalvageRenderer {
  private readonly labels = new Map<number, Phaser.GameObjects.BitmapText>();

  constructor(private readonly scene: Phaser.Scene) {}

  render(
    state: GameState,
    ground: Phaser.GameObjects.Graphics,
    overlay: Phaser.GameObjects.Graphics,
  ): void {
    const pixel = 1 / this.scene.cameras.main.zoom;
    const live = new Set<number>();
    for (const pile of state.map.deposits) {
      if (!pile.salvage) continue;
      live.add(pile.id);
      const x = pile.x * WORLD_TO_SCREEN,
        y = pile.y * WORLD_TO_SCREEN;
      drawSalvagePile(ground, x, y);

      let label = this.labels.get(pile.id);
      if (!label) {
        label = this.scene.add
          .bitmapText(0, 0, HEALTH_DIGITS_FONT, "", HEALTH_GLYPH_ADVANCE_PX)
          .setDepth(10001)
          .setName(`salvage-${pile.id}`);
        this.labels.set(pile.id, label);
      }
      const text = String(pile.amount);
      if (label.text !== text) label.setText(text).setTint(0xf3e6b8);
      label.setVisible(true).setScale(pixel);
      const width = (text.length * HEALTH_GLYPH_ADVANCE_PX + 10) * pixel,
        height = 14 * pixel,
        left = x - width / 2,
        top = y - 0.45 * TILE_PIXELS - height;
      overlay.fillStyle(0x111a18, 0.95);
      overlay.fillRoundedRect(left, top, width, height, 3 * pixel);
      overlay.lineStyle(pixel, SALVAGE_AMBER, 0.9);
      overlay.strokeRoundedRect(left, top, width, height, 3 * pixel);
      label.setPosition(x - label.width / 2, top + pixel);
    }
    for (const [id, label] of this.labels)
      if (!live.has(id)) {
        label.destroy();
        this.labels.delete(id);
      }
  }

  /** A new match starts without piles. */
  reset(): void {
    for (const label of this.labels.values()) label.destroy();
    this.labels.clear();
  }
}
