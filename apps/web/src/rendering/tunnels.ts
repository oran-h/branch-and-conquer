import type Phaser from "phaser";
import type { GameState, Point } from "@bac/shared";
import { BUILD_RADIUS_TILES, tunnelRoute } from "@bac/content";
import { headquarters, siteCheck, tunnelQuote } from "@bac/simulation";
import { tunnelPlacement } from "../input/tunnels";
import { WORLD_TO_SCREEN as scale, TILE_PIXELS } from "./metrics";

type Graphics = Phaser.GameObjects.Graphics;

function routeLine(
  g: Graphics,
  route: readonly Point[],
  color: number,
  selected: boolean,
): void {
  g.lineStyle(selected ? 4 : 2, color, selected ? 0.85 : 0.5);
  for (let i = 1; i < route.length; i++) {
    const a = route[i - 1]!,
      b = route[i]!;
    g.lineBetween(
      a.x * scale,
      a.y * scale,
      (a.x + (b.x - a.x) * 0.65) * scale,
      (a.y + (b.y - a.y) * 0.65) * scale,
    );
  }
}

export function drawTunnels(
  g: Graphics,
  state: GameState,
  selected: readonly number[],
): void {
  for (const t of state.tunnels) {
    const highlighted = t.entrances.some((id) => selected.includes(id));
    routeLine(g, t.route, t.collapsed ? 0xf2735e : 0xd2b77f, highlighted);
    if (highlighted)
      for (const p of [t.route[0]!, t.route.at(-1)!]) {
        g.lineStyle(2, 0xe9dba8, 0.95);
        g.strokeCircle(p.x * scale, p.y * scale, 28);
      }
  }
  for (const e of state.entities)
    if (e.tunnel && e.health > 0) {
      const x = e.x * scale,
        y = e.y * scale;
      const color = e.owner === 0 ? 0x87c9ef : 0xf28c78;
      g.fillStyle(0x091510, 0.95);
      g.fillCircle(x, y, 8);
      g.lineStyle(2, color, 1);
      g.strokeCircle(x, y, 8);
      g.fillStyle(color, 1);
      if (e.kind === "medic") {
        g.fillRect(x - 4, y - 1, 8, 2);
        g.fillRect(x - 1, y - 4, 2, 8);
      } else g.fillCircle(x, y, 3);
      g.fillStyle(0x091510);
      g.fillRect(x - 10, y - 14, 20, 3);
      g.fillStyle(color);
      g.fillRect(x - 10, y - 14, (20 * e.health) / e.maxHealth, 3);
    }
  for (const event of state.events)
    if (
      event.tunnelId !== undefined &&
      event.type === "shot" &&
      state.tick - event.tick < 5
    ) {
      g.lineStyle(2, 0xf4d390, 0.9);
      g.lineBetween(
        event.from.x * scale,
        event.from.y * scale,
        event.to.x * scale,
        event.to.y * scale,
      );
    }
}

export function drawTunnelPreview(g: Graphics, state: GameState): void {
  const p = tunnelPlacement();
  if (!p.active) return;
  if (!p.start) {
    const hq = headquarters(state, 0);
    if (hq) {
      g.lineStyle(1, 0xd2b77f, 0.7);
      g.strokeCircle(
        hq.x * scale,
        hq.y * scale,
        BUILD_RADIUS_TILES * TILE_PIXELS,
      );
    }
  }
  if (!p.hover) return;
  const quote = p.start
    ? tunnelQuote(state, 0, p.start, p.hover)
    : siteCheck(state, 0, "tunnel-entrance", p.hover.tileX, p.hover.tileY);
  const color = quote.ok ? 0xd2dba0 : 0xf2735e;
  if (p.start) routeLine(g, tunnelRoute(p.start, p.hover), color, true);
  for (const tile of p.start ? [p.start, p.hover] : [p.hover]) {
    g.fillStyle(color, 0.25);
    g.fillRect(
      tile.tileX * TILE_PIXELS,
      tile.tileY * TILE_PIXELS,
      TILE_PIXELS,
      TILE_PIXELS,
    );
    g.lineStyle(2, color);
    g.strokeRect(
      tile.tileX * TILE_PIXELS,
      tile.tileY * TILE_PIXELS,
      TILE_PIXELS,
      TILE_PIXELS,
    );
  }
}
