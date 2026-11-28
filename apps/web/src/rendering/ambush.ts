import type Phaser from "phaser";
import type { GameState, Point } from "@bac/shared";
import { AMBUSH_RADIUS } from "@bac/content";
import { ambushCheck } from "@bac/simulation";
import { hoveredAmbush, targetingAmbush } from "../input/ambush";
import { WORLD_TO_SCREEN as scale } from "./metrics";

function zone(
  g: Phaser.GameObjects.Graphics,
  center: Point,
  color: number,
  alpha: number,
): void {
  const x = center.x * scale,
    y = center.y * scale,
    radius = AMBUSH_RADIUS * scale;
  g.fillStyle(color, alpha * 0.06);
  g.fillCircle(x, y, radius);
  g.lineStyle(2, color, alpha);
  g.strokeCircle(x, y, radius);
  g.strokeCircle(x, y, 7);
  g.lineBetween(x - 13, y, x + 13, y);
  g.lineBetween(x, y - 13, x, y + 13);
}

/** Owner-private zones appear only for selected members, through observed state. */
export function drawAmbushes(
  g: Phaser.GameObjects.Graphics,
  state: GameState,
  selected: number[],
): void {
  const drawn = new Set<number>();
  for (const entity of state.entities) {
    if (entity.owner !== 0 || !entity.ambush || !selected.includes(entity.id))
      continue;
    const x = entity.x * scale,
      y = entity.y * scale;
    g.lineStyle(2, 0x8de3e6, 0.95);
    g.strokeRect(x - 8, y - 8, 16, 16);
    if (drawn.has(entity.ambush.id)) continue;
    drawn.add(entity.ambush.id);
    zone(g, entity.ambush.center, 0x8de3e6, 0.85);
  }
  const hover = hoveredAmbush();
  if (targetingAmbush() && hover)
    zone(
      g,
      hover,
      ambushCheck(state, 0, selected, hover).ok ? 0x8de3e6 : 0xf0786c,
      0.95,
    );
  for (const event of state.events)
    if (
      event.type === "ambush-triggered" &&
      event.owner === 0 &&
      selected.includes(event.entityId)
    )
      zone(g, event.to, 0xf4d78a, 0.8);
}
