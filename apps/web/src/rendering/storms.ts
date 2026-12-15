import type Phaser from "phaser";
import { TILE, type GameState } from "@bac/shared";
import { STORM_WARNING_TICKS } from "@bac/content";
import { stormTiles } from "@bac/simulation";
import { stormAim } from "../input/storm";
import { TILE_PIXELS } from "./metrics";
import { pointerWorld } from "./pointer-world";

type Graphics = Phaser.GameObjects.Graphics;

/** Ticks the lightning and flash of an impact stay on screen. */
const IMPACT_TICKS = 18;

let drawnAim: readonly { tileX: number; tileY: number }[] = [];

/** The tiles the storm aiming preview outlined in the last rendered frame. */
export function drawnStormAim(): readonly { tileX: number; tileY: number }[] {
  return drawnAim;
}

/** A hatched square with a dark under-stroke, readable on any ground. */
function markTile(
  g: Graphics,
  tileX: number,
  tileY: number,
  color: number,
  alpha: number,
): void {
  const size = TILE_PIXELS - 4,
    left = tileX * TILE_PIXELS + 2,
    top = tileY * TILE_PIXELS + 2;
  g.lineStyle(1, color, 0.5 * alpha);
  for (let k = 8; k < 2 * size; k += 8)
    g.lineBetween(
      left + Math.min(k, size),
      top + Math.max(0, k - size),
      left + Math.max(0, k - size),
      top + Math.min(k, size),
    );
  g.lineStyle(3, 0x14180f, 0.8 * alpha);
  g.strokeRect(left, top, size, size);
  g.lineStyle(1.5, color, alpha);
  g.strokeRect(left, top, size, size);
}

/** A jagged bolt from above the screen point down to (x, y). */
function bolt(g: Graphics, x: number, y: number, seed: number, alpha: number) {
  let px = x + ((seed * 37) % 30) - 15,
    py = y - 180;
  g.lineStyle(5, 0x9fd8ff, 0.35 * alpha);
  const points: [number, number][] = [[px, py]];
  for (let i = 1; i <= 6; i++) {
    px = x + (((seed + i) * 53) % 28) - 14;
    py = y - 180 + (180 * i) / 6;
    points.push([i === 6 ? x : px, py]);
  }
  for (let i = 1; i < points.length; i++)
    g.lineBetween(...points[i - 1]!, ...points[i]!);
  g.lineStyle(2, 0xffffff, alpha);
  for (let i = 1; i < points.length; i++)
    g.lineBetween(...points[i - 1]!, ...points[i]!);
}

/**
 * Pending storms (seen by both players, so units can scatter), their
 * impacts, and the local aiming preview. Purely presentational: every
 * position comes from authoritative state, the pointer only drives the preview.
 */
export function drawStorms(g: Graphics, state: Readonly<GameState>): void {
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  for (const storm of state.storms) {
    const left = storm.impactTick - state.tick;
    // The warning pulses faster as impact approaches.
    const pulse = reduced
      ? 1
      : 0.6 + 0.4 * Math.abs(Math.sin((STORM_WARNING_TICKS - left) / 3));
    const color = storm.owner === 0 ? 0x73c8f5 : 0xf57d68;
    for (const tile of stormTiles(state, storm.tileX, storm.tileY))
      markTile(g, tile.tileX, tile.tileY, color, pulse);
    const cx = (storm.tileX + 0.5) * TILE_PIXELS,
      cy = (storm.tileY + 0.5) * TILE_PIXELS;
    // A ring that closes in on the centre as the countdown runs out.
    const radius = 18 + (left / STORM_WARNING_TICKS) * 40;
    g.lineStyle(2, 0xfff2b0, 0.9);
    g.strokeCircle(cx, cy, radius);
  }
  for (const event of state.events) {
    if (event.type !== "storm-impact") continue;
    const age = state.tick - event.tick;
    if (age >= IMPACT_TICKS) continue;
    const fade = (IMPACT_TICKS - age) / IMPACT_TICKS;
    const tileX = Math.floor(event.to.x / TILE),
      tileY = Math.floor(event.to.y / TILE);
    const tiles = stormTiles(state, tileX, tileY);
    g.fillStyle(0xdff3ff, 0.35 * fade);
    for (const tile of tiles)
      g.fillRect(
        tile.tileX * TILE_PIXELS,
        tile.tileY * TILE_PIXELS,
        TILE_PIXELS,
        TILE_PIXELS,
      );
    if (!reduced)
      tiles.forEach((tile, index) => {
        if ((index + age) % 2) return;
        bolt(
          g,
          (tile.tileX + 0.5) * TILE_PIXELS,
          (tile.tileY + 0.5) * TILE_PIXELS,
          event.tick + index,
          fade,
        );
      });
  }
  const input = g.scene?.input;
  const camera = g.scene?.cameras?.main;
  const world =
    input && camera && input.isOver
      ? pointerWorld(camera, input.activePointer.x, input.activePointer.y)
      : undefined;
  drawnAim = stormAim(world);
  for (const tile of drawnAim) markTile(g, tile.tileX, tile.tileY, 0xffd27a, 1);
}
