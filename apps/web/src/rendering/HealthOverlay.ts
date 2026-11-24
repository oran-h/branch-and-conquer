import Phaser from "phaser";
import type { GameState, Point } from "@bac/shared";
import { entitySheet } from "../art/units3d";
import { WORLD_TO_SCREEN } from "./metrics";
import { placeHealthLabel } from "./health-label-layout";

const FONT = "battlefield-health-digits";
/** The digits atlas, shared with other screen-sized labels (salvage piles). */
export const HEALTH_DIGITS_FONT = FONT;
const GLYPHS = "0123456789/";
const CELL = 12;
// Keep the display in screen pixels so zooming does not inflate the labels.
// This fixed-width atlas uses the cell width as its native font size.
const GLYPH_ADVANCE_PX = 5.5;
export const HEALTH_GLYPH_ADVANCE_PX = GLYPH_ADVANCE_PX;
const SIDE_PADDING = 5;
const PANEL_HEIGHT = 17;
const TRACK_HEIGHT = 2;
const TRACK_INSET = 3;

function installDigits(scene: Phaser.Scene): void {
  if (scene.cache.bitmapFont.has(FONT)) return;
  const texture = scene.textures.createCanvas(FONT, CELL * GLYPHS.length, 24)!;
  const context = texture.context;
  context.font = "bold 19px Menlo, Consolas, monospace";
  context.textAlign = "center";
  context.fillStyle = "#fff";
  for (const [i, char] of [...GLYPHS].entries()) {
    const x = CELL * (i + 0.5);
    context.fillText(char, x, 18);
  }
  texture.refresh();
  const data = Phaser.GameObjects.RetroFont.Parse(scene, {
    image: FONT,
    width: CELL,
    height: 24,
    chars: GLYPHS,
    charsPerRow: GLYPHS.length,
    "offset.x": 0,
    "offset.y": 0,
    "spacing.x": 0,
    "spacing.y": 0,
    lineSpacing: 0,
  });
  scene.cache.bitmapFont.add(FONT, data);
}

export class HealthOverlay {
  private readonly labels = new Map<number, Phaser.GameObjects.BitmapText>();
  constructor(private readonly scene: Phaser.Scene) {
    installDigits(scene);
  }

  render(
    state: GameState,
    previous: ReadonlyMap<number, Point>,
    blend: number,
    g: Phaser.GameObjects.Graphics,
  ): void {
    const { worldView, zoom } = this.scene.cameras.main;
    const pixel = 1 / zoom;
    const occupied: ReturnType<typeof placeHealthLabel>[] = [];
    const live = new Set<number>();
    const bodyHeight = entitySheet("headquarters")?.height ?? 53;
    for (const entity of state.entities) {
      if (entity.kind !== "headquarters") continue;
      live.add(entity.id);
      const start = previous.get(entity.id) ?? entity;
      const x = (start.x + (entity.x - start.x) * blend) * WORLD_TO_SCREEN;
      const y = (start.y + (entity.y - start.y) * blend) * WORLD_TO_SCREEN;
      const anchorY = y - bodyHeight - 4 * pixel;
      let label = this.labels.get(entity.id);
      if (
        x < worldView.left ||
        x > worldView.right ||
        y < worldView.top ||
        anchorY > worldView.bottom
      ) {
        label?.setVisible(false);
        continue;
      }
      if (!label) {
        label = this.scene.add
          .bitmapText(0, 0, FONT, "", GLYPH_ADVANCE_PX)
          .setDepth(10001)
          .setName(`health-${entity.id}`);
        this.labels.set(entity.id, label);
      }
      const current = String(entity.health);
      const maximum = String(entity.maxHealth);
      const value = `${current}/${maximum}`;
      if (label.text !== value) {
        label
          .setText(value)
          .setCharacterTint(0, current.length, 0, 0xf1f5ee)
          .setCharacterTint(current.length, -1, 0, 0xb4c2b9);
      }
      label.setVisible(true).setScale(pixel);
      // Reserve the full-health width so the panel does not resize on damage.
      const width =
        Math.ceil(
          (maximum.length * 2 + 1) * GLYPH_ADVANCE_PX + SIDE_PADDING * 2,
        ) * pixel;
      const height = (PANEL_HEIGHT + (entity.maxShield > 0 ? 3 : 0)) * pixel;
      const box = placeHealthLabel(
        x,
        anchorY,
        width,
        height,
        worldView,
        occupied,
      );
      const cx = (box.left + box.right) / 2;
      if (
        Math.abs(cx - x) > 3 * pixel ||
        Math.abs(box.bottom - anchorY) > 3 * pixel
      ) {
        g.lineStyle(pixel, 0xaebeb4, 0.5);
        g.lineBetween(x, anchorY, cx, box.bottom);
      }
      g.fillStyle(0x111a18, 0.97);
      g.fillRoundedRect(box.left, box.top, width, height, 3 * pixel);
      g.lineStyle(pixel, 0x789187, 0.45);
      g.strokeRoundedRect(box.left, box.top, width, height, 3 * pixel);
      label.setPosition(cx - label.width / 2, box.top + pixel);

      const trackX = box.left + TRACK_INSET * pixel;
      const trackY = box.top + 12 * pixel;
      const trackWidth = width - 2 * TRACK_INSET * pixel;
      const trackHeight = TRACK_HEIGHT * pixel;
      this.drawTrack(
        g,
        trackX,
        trackY,
        trackWidth,
        trackHeight,
        entity.health / entity.maxHealth,
        entity.owner === 0 ? 0x89c9de : 0xf18c78,
      );
      if (entity.maxShield > 0) {
        this.drawTrack(
          g,
          trackX,
          trackY + 3 * pixel,
          trackWidth,
          trackHeight,
          entity.shield / entity.maxShield,
          0x5bc0eb,
        );
      }
    }
    for (const [id, label] of this.labels) {
      if (!live.has(id)) {
        label.destroy();
        this.labels.delete(id);
      }
    }
  }
  private drawTrack(
    g: Phaser.GameObjects.Graphics,
    x: number,
    y: number,
    width: number,
    height: number,
    fraction: number,
    color: number,
  ): void {
    g.fillStyle(0x34453f);
    g.fillRect(x, y, width, height);
    g.fillStyle(color);
    g.fillRect(x, y, width * Phaser.Math.Clamp(fraction, 0, 1), height);
  }

  reset(): void {
    for (const label of this.labels.values()) label.destroy();
    this.labels.clear();
  }
}
