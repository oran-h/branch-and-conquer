import type Phaser from "phaser";
import type { GameState } from "@bac/shared";
import { ROBOT_DOG_DISARM_TICKS } from "@bac/content";
import { TILE_PIXELS } from "./metrics";

export function drawMines(
  g: Phaser.GameObjects.Graphics,
  state: GameState,
): void {
  if (!state.mines.length) return;
  const completion = new Map<number, number>();
  for (const unit of state.entities) {
    const order = unit.order;
    if (
      unit.health <= 0 ||
      order.type !== "disarm-mine" ||
      order.completesAt === null
    )
      continue;
    const earliest = completion.get(order.mineId) ?? Infinity;
    completion.set(order.mineId, Math.min(earliest, order.completesAt));
  }

  for (const mine of state.mines) {
    const x = (mine.tileX + 0.5) * TILE_PIXELS,
      y = (mine.tileY + 0.5) * TILE_PIXELS;
    const color = mine.owner === 0 ? 0x73c8f5 : 0xf57d68;
    // Tile corners and a crystal distinguish the marker from unit selection rings.
    g.lineStyle(2, color, 0.9);
    g.strokeRoundedRect(x - 15, y - 15, 30, 30, 4);
    g.fillStyle(0x162024, 1);
    g.fillCircle(x, y, 7);
    g.fillStyle(color, 1);
    g.fillTriangle(x, y - 5, x - 4, y + 2, x + 4, y + 2);
    const completesAt =
      mine.id === undefined ? undefined : completion.get(mine.id);
    if (completesAt !== undefined) {
      const fraction = Math.max(
        0,
        Math.min(1, 1 - (completesAt - state.tick) / ROBOT_DOG_DISARM_TICKS),
      );
      g.fillStyle(0x162024, 0.95);
      g.fillRect(x - 11, y + 6, 22, 6);
      g.lineStyle(1, 0xffdc8f);
      g.strokeRect(x - 11, y + 6, 22, 6);
      g.fillStyle(0xffdc8f);
      g.fillRect(x - 10, y + 7, 20 * fraction, 4);
    }
  }
}
