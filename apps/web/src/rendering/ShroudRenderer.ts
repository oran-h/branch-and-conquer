import type Phaser from "phaser";
import type { GameState } from "@bac/shared";
import { TILE_PIXELS } from "./metrics";

/** Unexplored ground, on the battlefield and the minimap. */
export const SHROUD_COLOR = "#060a08";
const SHROUD = 0x060a08;
/**
 * Above every terrain and entity sprite (their depth is their screen y), and
 * below the overlays that carry selection, orders and placement feedback.
 */
const SHROUD_DEPTH = 9000;

/**
 * Covers the player's unexplored tiles. Exploration is permanent, so it only
 * redraws when the number of explored tiles changes. Drawing only: what is
 * explored comes from the simulation (`state.explored`).
 */
export class ShroudRenderer {
  private readonly graphics: Phaser.GameObjects.Graphics;
  private drawn = -1;

  constructor(scene: Phaser.Scene) {
    this.graphics = scene.add.graphics().setDepth(SHROUD_DEPTH);
  }

  render(state: GameState): void {
    const explored = state.explored[0],
      { width, height } = state.map;
    let count = 0;
    for (const tile of explored) count += tile;
    if (count === this.drawn) return;
    this.drawn = count;
    const g = this.graphics.clear().fillStyle(SHROUD, 1);
    // One rectangle per run of unexplored tiles in a row keeps it cheap.
    for (let y = 0; y < height; y++) {
      let start = -1;
      for (let x = 0; x <= width; x++) {
        const hidden = x < width && explored[y * width + x] !== 1;
        if (hidden && start < 0) start = x;
        else if (!hidden && start >= 0) {
          g.fillRect(
            start * TILE_PIXELS,
            y * TILE_PIXELS,
            (x - start) * TILE_PIXELS,
            TILE_PIXELS,
          );
          start = -1;
        }
      }
    }
  }

  /** A new match starts with a fresh shroud. */
  reset(): void {
    this.drawn = -1;
    this.graphics.clear();
  }
}
