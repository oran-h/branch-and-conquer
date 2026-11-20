import type Phaser from "phaser";
import type { EntityKind, PlayerId } from "@bac/shared";
import { TEAM_COLORS } from "./entity-textures";
import { PRESENTATION } from "./presentation";
import { portraitFrame } from "./units3d";
import { PortraitFrameCache } from "./portrait-frame-cache";

const portraitFrames = new PortraitFrameCache();

/**
 * Portraits for HTML views such as the command panel and the Almanac.
 *
 * A kind with a baked 3D sheet shows its frame facing the viewer. Any other
 * kind (the turret, for example) is painted with the same drawing
 * and team colour as its battlefield texture.
 *
 * Portraits are drawn straight into the canvas that shows them. Reading
 * pixels back from an accelerated canvas (`toDataURL`, or drawing *from* a
 * battlefield texture canvas) blocked the main thread for seconds under
 * software WebGL (#68), so a portrait is drawn only from a decoded sheet
 * image or painted afresh, and is never serialized. These small canvases are
 * kept in CPU memory (`willReadFrequently`): GPU backing gains nothing at
 * this size, and reading them back stays cheap.
 */

function context(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  // Options apply on a canvas's first getContext call.
  return canvas.getContext("2d", { willReadFrequently: true })!;
}

/** Draws the portrait into `canvas`; false when `kind` has no artwork yet. */
export function drawPortrait(
  scene: Phaser.Scene,
  kind: EntityKind,
  owner: PlayerId,
  canvas: HTMLCanvasElement,
): boolean {
  const frame = portraitFrame(scene, kind, owner);
  if (frame) {
    const { width, height } = frame;
    const crop = portraitFrames.get(frame);
    canvas.width = width;
    canvas.height = height;
    context(canvas).drawImage(crop, 0, 0);
    return true;
  }
  const painted = PRESENTATION[kind];
  if (!painted) return false;
  canvas.width = canvas.height = painted.textureSize;
  painted.draw(context(canvas), TEAM_COLORS[owner]);
  return true;
}
