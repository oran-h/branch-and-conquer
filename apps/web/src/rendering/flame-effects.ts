import type Phaser from "phaser";
import { FLAME_BURN_TICKS } from "@bac/content";
import type { GameState, Point } from "@bac/shared";
import { WORLD_TO_SCREEN } from "./metrics";

export function drawLingeringFlames(
  state: GameState,
  previous: ReadonlyMap<number, Point>,
  blend: number,
  g: Phaser.GameObjects.Graphics,
): void {
  const clock = state.tick - 1 + blend;
  for (const unit of state.entities) {
    if (!unit.burn || unit.health <= 0 || unit.tunnel) continue;
    const left = unit.burn.until - clock;
    if (left <= 0) continue;
    const age = FLAME_BURN_TICKS - left;
    const start = previous.get(unit.id) ?? unit;
    const x = (start.x + (unit.x - start.x) * blend) * WORLD_TO_SCREEN;
    const y = (start.y + (unit.y - start.y) * blend) * WORLD_TO_SCREEN;
    const glow = Math.min(1, left / 7);
    g.fillStyle(0xff792f, 0.24 * glow);
    g.fillEllipse(x, y - 6, 23, 13);
    for (let i = -1; i <= 1; i++) {
      const offset = i * 6;
      const phase = (age * 0.57 + i * 2 + unit.id) % (2 * Math.PI);
      const height = 12 + 5 * Math.sin(phase);
      const tip = x + offset + 3 * Math.cos(phase);
      g.fillStyle(0xf46122, 0.86 * glow);
      g.fillTriangle(
        x + offset - 5,
        y - 4,
        x + offset + 5,
        y - 4,
        tip,
        y - 4 - height,
      );
      g.fillStyle(0xffd86a, 0.9 * glow);
      g.fillTriangle(
        x + offset - 2,
        y - 5,
        x + offset + 2,
        y - 5,
        tip,
        y - 5 - height * 0.6,
      );
    }
  }
}
