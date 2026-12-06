import type Phaser from "phaser";
import type { GameState, Trench } from "@bac/shared";
import { TRENCH_RANGE_TILES } from "@bac/content";
import { validateTrench, validateFillTrench } from "@bac/simulation";
import { TILE_PIXELS, WORLD_TO_SCREEN as scale } from "./metrics";

function drawSandbag(
  g: Phaser.GameObjects.Graphics,
  cx: number,
  cy: number,
  w: number,
  h: number,
): void {
  // Subtle drop shadow under each sandbag
  g.fillStyle(0x251c12, 0.5);
  g.fillRoundedRect(cx - w / 2 + 1, cy - h / 2 + 1.5, w, h, 3);
  // Sandbag woven burlap body
  g.fillStyle(0x9a8963, 0.96);
  g.fillRoundedRect(cx - w / 2, cy - h / 2, w, h, 3);
  // Top sunlight highlight
  g.fillStyle(0xc5b58d, 0.85);
  g.fillRoundedRect(cx - w / 2 + 1.5, cy - h / 2 + 1, w - 3, h * 0.45, 2);
  // Crisp seam outline
  g.lineStyle(1, 0x4b3f2b, 0.9);
  g.strokeRoundedRect(cx - w / 2, cy - h / 2, w, h, 3);
}

/**
 * Draws dug-out military trenches directly on the ground layer with stepped
 * earth walls, wooden duckboards, sandbagged parapets, and seamless connections
 * between adjacent trench tiles.
 */
export function drawTrenches(
  g: Phaser.GameObjects.Graphics,
  trenches: readonly Trench[],
): void {
  if (!trenches.length) return;
  const byKey = new Set(trenches.map((t) => `${t.tileX},${t.tileY}`));
  const has = (x: number, y: number) => byKey.has(`${x},${y}`);

  // Pass 1: organic dirt berm & outer excavated lip (extends into connected neighbors)
  for (const trench of trenches) {
    const x = trench.tileX * TILE_PIXELS;
    const y = trench.tileY * TILE_PIXELS;
    const n = has(trench.tileX, trench.tileY - 1);
    const s = has(trench.tileX, trench.tileY + 1);
    const w = has(trench.tileX - 1, trench.tileY);
    const e = has(trench.tileX + 1, trench.tileY);

    const bx = x + (w ? 0 : 1);
    const by = y + (n ? 0 : 1);
    const bw = TILE_PIXELS - (w ? 0 : 1) - (e ? 0 : 1);
    const bh = TILE_PIXELS - (n ? 0 : 1) - (s ? 0 : 1);

    // Outer excavated soil mound with subtle bevel highlight
    g.fillStyle(0x5e4a31, 0.92);
    g.fillRoundedRect(bx, by, bw, bh, 6);

    // Inner sloped earth cut
    const ix = x + (w ? 0 : 4);
    const iy = y + (n ? 0 : 4);
    const iw = TILE_PIXELS - (w ? 0 : 4) - (e ? 0 : 4);
    const ih = TILE_PIXELS - (n ? 0 : 4) - (s ? 0 : 4);
    g.fillStyle(0x4b3824, 0.98);
    g.fillRoundedRect(ix, iy, iw, ih, 4);

    // Deep recessed trench floor (darker bottom with vertical north wall drop shadow)
    const fx = x + (w ? 0 : 7);
    const fy = y + (n ? 0 : 11);
    const fw = TILE_PIXELS - (w ? 0 : 7) - (e ? 0 : 7);
    const fh = TILE_PIXELS - (n ? 0 : 11) - (s ? 0 : 6);
    g.fillStyle(0x160f09, 0.99);
    g.fillRoundedRect(fx, fy, fw, fh, 3);

    // Steep north inner cliff shadow (gives strong 3D downward depth cue)
    if (!n) {
      g.fillStyle(0x2c2014, 0.95);
      g.fillRect(fx, iy + 2, fw, 7);
      g.fillStyle(0x0c0805, 0.72);
      g.fillRect(fx, fy, fw, 4);
    }

    // Wooden duckboard planks recessed at the bottom of the pit
    g.lineStyle(2, 0x5c452d, 0.65);
    if (w || e) {
      for (let px = fx + 4; px < fx + fw - 2; px += 7) {
        g.lineBetween(px, fy + 3, px, fy + fh - 2);
      }
    } else {
      for (let py = fy + 4; py < fy + fh - 2; py += 7) {
        g.lineBetween(fx + 2, py, fx + fw - 2, py);
      }
    }
  }

  // Pass 2: sandbag parapets along every exposed (non-connected) edge + team flag accent
  for (const trench of trenches) {
    const x = trench.tileX * TILE_PIXELS;
    const y = trench.tileY * TILE_PIXELS;
    const n = has(trench.tileX, trench.tileY - 1);
    const s = has(trench.tileX, trench.tileY + 1);
    const w = has(trench.tileX - 1, trench.tileY);
    const e = has(trench.tileX + 1, trench.tileY);

    if (!n) {
      drawSandbag(g, x + 11, y + 4.5, 11, 5.5);
      drawSandbag(g, x + 22, y + 4, 11, 5.5);
      drawSandbag(g, x + 31, y + 5, 10, 5.5);
    }
    if (!s) {
      drawSandbag(g, x + 10, y + TILE_PIXELS - 4.5, 11, 5.5);
      drawSandbag(g, x + 21, y + TILE_PIXELS - 4, 11, 5.5);
      drawSandbag(g, x + 31, y + TILE_PIXELS - 5, 10, 5.5);
    }
    if (!w) {
      drawSandbag(g, x + 4.5, y + 14, 5.5, 10);
      drawSandbag(g, x + 4.5, y + 26, 5.5, 10);
    }
    if (!e) {
      drawSandbag(g, x + TILE_PIXELS - 4.5, y + 14, 5.5, 10);
      drawSandbag(g, x + TILE_PIXELS - 4.5, y + 26, 5.5, 10);
    }

    // Small team marker post on top-left sandbag corner so ownership is clear
    const teamColor = trench.owner === 0 ? 0x62b7e8 : 0xe86c58;
    g.fillStyle(teamColor, 0.92);
    g.fillCircle(x + 7, y + 7, 2.5);
  }
}

/** Draws the 2-tile dig range around the Sentinel and a valid/blocked tile preview. */
export function drawTrenchPreview(
  g: Phaser.GameObjects.Graphics,
  state: Readonly<GameState>,
  sentinelId: number | undefined,
  hovered: { tileX: number; tileY: number } | undefined,
  mode: "dig" | "fill" = "dig",
): void {
  if (sentinelId === undefined) return;
  const sentinel = state.entities.find((e) => e.id === sentinelId);
  if (!sentinel) return;
  const sx = sentinel.x * scale;
  const sy = sentinel.y * scale;
  g.lineStyle(1.5, 0xcde79b, 0.55);
  g.strokeCircle(
    sx,
    sy,
    (mode === "fill" ? 1.5 : TRENCH_RANGE_TILES + 0.5) * TILE_PIXELS,
  );
  if (!hovered) return;
  const validate = mode === "fill" ? validateFillTrench : validateTrench;
  const ok = validate(state, 0, sentinelId, hovered.tileX, hovered.tileY).ok;
  const color = ok ? 0x8de07a : 0xee6a5c;
  const x = hovered.tileX * TILE_PIXELS;
  const y = hovered.tileY * TILE_PIXELS;
  g.fillStyle(color, 0.28);
  g.fillRoundedRect(x + 2, y + 2, TILE_PIXELS - 4, TILE_PIXELS - 4, 4);
  g.lineStyle(2, color, 0.9);
  g.strokeRoundedRect(x + 2, y + 2, TILE_PIXELS - 4, TILE_PIXELS - 4, 4);
}
