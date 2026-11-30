import type Phaser from "phaser";
import { TILE } from "@bac/shared";
import { IRON_CURTAIN_RADIUS } from "@bac/content";
import { ironCurtainAim } from "../input/iron-curtain";
import { TILE_PIXELS } from "./metrics";
import { pointerWorld } from "./pointer-world";
import { dashedCircle } from "./smoke-screens";
import {
  publishIronCurtains,
  setIronCurtainPreview,
} from "./iron-curtain-tint";

type Graphics = Phaser.GameObjects.Graphics;

let drawnAim: { tileX: number; tileY: number } | undefined;

/** The tile the aiming preview circled in the last rendered frame. */
export function drawnIronCurtainAim():
  { tileX: number; tileY: number } | undefined {
  return drawnAim;
}

const RADIUS = (IRON_CURTAIN_RADIUS / TILE) * TILE_PIXELS;
const CRIMSON = 0xe0323c;

/**
 * The Iron Curtain's aiming circle (#810), seen only by the player aiming:
 * a translucent red disc with a bold dashed edge that follows the mouse. The
 * units and buildings it would protect turn pink (the entity renderer, on
 * the next frame). Once cast, the circle goes and only the protected units
 * and buildings stay red, painted by the entity renderer, which runs first;
 * this also publishes what it painted. Purely presentational.
 */
export function drawIronCurtains(g: Graphics): void {
  publishIronCurtains();
  const input = g.scene?.input;
  const camera = g.scene?.cameras?.main;
  const world =
    input && camera && input.isOver
      ? pointerWorld(camera, input.activePointer.x, input.activePointer.y)
      : undefined;
  drawnAim = ironCurtainAim(world);
  setIronCurtainPreview(drawnAim);
  if (!drawnAim) return;
  const cx = (drawnAim.tileX + 0.5) * TILE_PIXELS,
    cy = (drawnAim.tileY + 0.5) * TILE_PIXELS;
  g.fillStyle(CRIMSON, 0.18);
  g.fillCircle(cx, cy, RADIUS);
  dashedCircle(g, cx, cy, RADIUS, 0xff5a5a, 1);
}
