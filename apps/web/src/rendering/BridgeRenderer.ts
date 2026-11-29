import type Phaser from "phaser";
import type { GameState } from "@bac/shared";
import { BRIDGE_HEALTH } from "@bac/content";
import { bridgeAt } from "@bac/simulation";
import { drawBrokenBridge, spanBounds } from "../art/broken-bridge";
import {
  hoveredDemolishTile,
  targetingDemolishBridge,
} from "../input/demolish-bridge";
import { TILE_PIXELS, WORLD_TO_SCREEN as scale } from "./metrics";

/**
 * Above the battlefield texture (-1) and below the ground marks (-0.5) and
 * the ships (-0.25), so a ship sails over where the deck used to be.
 */
const BROKEN_BRIDGE_DEPTH = -0.6;

/**
 * Destructible bridges (#594): a broken-bridge picture over each collapsed
 * span, a health bar over a damaged one the player has explored, and the
 * highlighted span under the pointer while choosing one to demolish.
 */
export class BridgeRenderer {
  private broken = new Map<number, Phaser.GameObjects.Image>();

  constructor(private readonly scene: Phaser.Scene) {}

  render(state: GameState, g: Phaser.GameObjects.Graphics): void {
    for (const span of state.bridges) {
      if (span.health > 0) continue;
      if (!this.broken.has(span.id)) this.addBroken(state, span.id);
    }
    const explored = state.explored[0] ?? [];
    for (const span of state.bridges) {
      if (span.health <= 0 || span.health >= BRIDGE_HEALTH) continue;
      if (!span.tiles.some((tile) => explored[tile] === 1)) continue;
      const x = span.x * scale,
        y = span.y * scale - TILE_PIXELS * 0.6;
      g.fillStyle(0x18251b, 0.85);
      g.fillRect(x - 24, y - 1, 48, 5);
      const ratio = span.health / BRIDGE_HEALTH;
      g.fillStyle(ratio > 0.5 ? 0xd6c48a : ratio > 0.25 ? 0xe39b4f : 0xe0574a);
      g.fillRect(x - 23, y, 46 * ratio, 3);
    }
    const hover = targetingDemolishBridge() ? hoveredDemolishTile() : null;
    if (!hover) return;
    const span = bridgeAt(state, hover.tileX, hover.tileY);
    const tiles = span?.tiles ?? [hover.tileY * state.map.width + hover.tileX];
    for (const tile of tiles) {
      const px = (tile % state.map.width) * TILE_PIXELS,
        py = Math.floor(tile / state.map.width) * TILE_PIXELS;
      g.fillStyle(span ? 0xf0b45c : 0xf0786c, 0.25);
      g.fillRect(px, py, TILE_PIXELS, TILE_PIXELS);
      g.lineStyle(2, span ? 0xf6c977 : 0xf78c80, 0.9);
      g.strokeRect(px + 1, py + 1, TILE_PIXELS - 2, TILE_PIXELS - 2);
    }
  }

  private addBroken(state: GameState, id: number): void {
    const span = state.bridges.find((s) => s.id === id)!;
    const b = spanBounds(span.tiles, state.map.width);
    const margin = 1;
    const x0 = (b.x0 - margin) * TILE_PIXELS,
      y0 = (b.y0 - margin) * TILE_PIXELS;
    const width = (b.x1 - b.x0 + 1 + 2 * margin) * TILE_PIXELS,
      height = (b.y1 - b.y0 + 1 + 2 * margin) * TILE_PIXELS;
    const density = 2;
    const canvas = document.createElement("canvas");
    canvas.width = width * density;
    canvas.height = height * density;
    const c = canvas.getContext("2d")!;
    c.scale(density, density);
    c.translate(-x0, -y0);
    const ground = this.scene.textures.exists("battlefield")
      ? (this.scene.textures.get("battlefield").getSourceImage() as
          HTMLCanvasElement | HTMLImageElement)
      : undefined;
    drawBrokenBridge(c, state.map, span.tiles, state.seed + id * 97, ground);
    const key = `broken-bridge-${id}`;
    if (this.scene.textures.exists(key)) this.scene.textures.remove(key);
    this.scene.textures.addCanvas(key, canvas);
    this.broken.set(
      id,
      this.scene.add
        .image(x0, y0, key)
        .setOrigin(0)
        .setDisplaySize(width, height)
        .setDepth(BROKEN_BRIDGE_DEPTH),
    );
  }

  reset(): void {
    for (const image of this.broken.values()) image.destroy();
    this.broken.clear();
  }
}
