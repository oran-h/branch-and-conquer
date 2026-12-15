import type Phaser from "phaser";
import { FREEZE_FLIGHT_TICKS, FREEZE_TICKS } from "@bac/content";
import type { GameState, Point } from "@bac/shared";
import { WORLD_TO_SCREEN as scale } from "./metrics";

export function drawFreezeEffects(
  state: GameState,
  previous: ReadonlyMap<number, Point>,
  blend: number,
  g: Phaser.GameObjects.Graphics,
): void {
  const position = (unit: { id: number } & Point) => {
    const from = previous.get(unit.id) ?? unit;
    return {
      x: (from.x + (unit.x - from.x) * blend) * scale,
      y: (from.y + (unit.y - from.y) * blend) * scale,
    };
  };
  const clock = state.tick - 1 + blend;
  for (const shot of state.freezeShots ?? []) {
    const target = state.entities.find((unit) => unit.id === shot.targetId);
    if (!target || target.health <= 0 || target.tunnel) continue;
    const t = Math.max(
      0,
      Math.min(1, (clock - shot.launchTick) / FREEZE_FLIGHT_TICKS),
    );
    const end = position(target);
    const x = shot.from.x * scale * (1 - t) + end.x * t;
    const y = shot.from.y * scale * (1 - t) + end.y * t - 10;
    g.fillStyle(0x66dfff, 0.4);
    g.fillCircle(x, y, 8);
    g.fillStyle(0xe9fcff, 1);
    g.fillCircle(x, y, 4);
  }
  for (const unit of state.entities) {
    const left = (unit.frozenUntil ?? 0) - state.tick;
    if (left <= 0 || unit.health <= 0 || unit.tunnel) continue;
    const { x, y } = position(unit);
    g.fillStyle(0x7fdfff, 0.32);
    g.fillEllipse(x, y - 8, 28, 26);
    g.lineStyle(2, 0xb3f1ff, 0.95);
    g.strokeEllipse(x, y, 25, 12);
    g.fillStyle(0x20344b, 0.95);
    g.fillRect(x - 12, y - 30, 24, 4);
    g.fillStyle(0x9ceaff, 1);
    g.fillRect(x - 12, y - 30, (24 * left) / FREEZE_TICKS, 4);
  }
}
