import type Phaser from "phaser";
import { TILE, type GameState } from "@bac/shared";
import { SMOKE_SCREEN_RADIUS, SMOKE_SCREEN_TICKS } from "@bac/content";
import { smokeActive } from "@bac/simulation";
import { smokeAim } from "../input/smoke";
import { TILE_PIXELS } from "./metrics";
import { pointerWorld } from "./pointer-world";

type Graphics = Phaser.GameObjects.Graphics;

/** A cloud as drawn in the last frame: its centre tile and seconds left. */
export interface DrawnSmokeScreen {
  tileX: number;
  tileY: number;
  owner: 0 | 1;
  /** Fraction of its time left, 1 when just laid. */
  left: number;
}

let drawn: DrawnSmokeScreen[] = [];
let drawnAim: { tileX: number; tileY: number } | undefined;

/** The clouds drawn in the last rendered frame (#630). */
export function drawnSmokeScreens(): readonly DrawnSmokeScreen[] {
  return drawn;
}

/** The tile the aiming preview circled in the last rendered frame. */
export function drawnSmokeAim(): { tileX: number; tileY: number } | undefined {
  return drawnAim;
}

const RADIUS = (SMOKE_SCREEN_RADIUS / TILE) * TILE_PIXELS;

/**
 * A dashed circle with a dark under-stroke, readable on any ground. Also
 * the Iron Curtain's aiming preview (#810).
 */
export function dashedCircle(
  g: Graphics,
  cx: number,
  cy: number,
  radius: number,
  color: number,
  alpha: number,
): void {
  const steps = 32;
  for (let i = 0; i < steps; i += 2) {
    const a = (i / steps) * Math.PI * 2,
      b = ((i + 1) / steps) * Math.PI * 2;
    for (const [width, stroke, strength] of [
      [4, 0x14180f, 0.7],
      [2, color, 1],
    ] as const) {
      g.lineStyle(width, stroke, strength * alpha);
      g.beginPath();
      g.arc(cx, cy, radius, a, b);
      g.strokePath();
    }
  }
}

/**
 * Smoke Screens (#630), public to both players: a grey cloud with a dashed
 * edge, where direct fire stops, and an arc that shrinks as its time runs
 * out, so it reads without colour. Puffs drift unless motion is reduced.
 * Then the local aiming preview. Purely presentational.
 */
export function drawSmokeScreens(
  g: Graphics,
  state: Readonly<GameState>,
  time: number,
): void {
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  drawn = [];
  for (const screen of state.smokeScreens) {
    if (!smokeActive(state, screen)) continue;
    const cx = (screen.tileX + 0.5) * TILE_PIXELS,
      cy = (screen.tileY + 0.5) * TILE_PIXELS;
    const left = Math.max(
      0,
      (screen.startTick + SMOKE_SCREEN_TICKS - time) / SMOKE_SCREEN_TICKS,
    );
    // Puffs: a fixed ring of soft circles, drifting slowly.
    for (let i = 0; i < 9; i++) {
      const angle = (i / 9) * Math.PI * 2 + (reduced ? 0 : time / 90);
      const reach = i % 3 === 0 ? 0 : RADIUS * (0.35 + 0.25 * (i % 2));
      g.fillStyle(0xc6ced2, 0.32);
      g.fillCircle(
        cx + Math.cos(angle) * reach,
        cy + Math.sin(angle) * reach,
        RADIUS * (i % 3 === 0 ? 0.62 : 0.42),
      );
    }
    dashedCircle(g, cx, cy, RADIUS, 0xe8eef0, 1);
    // Time left: an arc from the top, clockwise, shrinking to nothing.
    g.lineStyle(3, screen.owner === 0 ? 0x73c8f5 : 0xf57d68, 0.95);
    g.beginPath();
    g.arc(cx, cy, RADIUS + 6, -Math.PI / 2, -Math.PI / 2 + left * Math.PI * 2);
    g.strokePath();
    drawn.push({
      tileX: screen.tileX,
      tileY: screen.tileY,
      owner: screen.owner,
      left,
    });
  }
  const input = g.scene?.input;
  const camera = g.scene?.cameras?.main;
  const world =
    input && camera && input.isOver
      ? pointerWorld(camera, input.activePointer.x, input.activePointer.y)
      : undefined;
  drawnAim = smokeAim(world);
  if (drawnAim)
    dashedCircle(
      g,
      (drawnAim.tileX + 0.5) * TILE_PIXELS,
      (drawnAim.tileY + 0.5) * TILE_PIXELS,
      RADIUS,
      0xffd27a,
      1,
    );
}
