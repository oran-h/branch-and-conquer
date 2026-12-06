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

/**
 * Finds the non-transparent bounding box of a portrait source canvas and
 * redraws it scaled to fill `target` with a small margin so every unit —
 * whether a small soldier or a large tank — fills the portrait frame cleanly.
 */
function drawFittedPortrait(
  source: HTMLCanvasElement,
  target: HTMLCanvasElement,
): void {
  const w = source.width;
  const h = source.height;
  const srcCtx = context(source);
  const { data } = srcCtx.getImageData(0, 0, w, h);
  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (data[(y * w + x) * 4 + 3]! > 16) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  // Match the baked 24° hero cell so PBR portraits are not downscaled first.
  const size = 128;
  target.width = size;
  target.height = size;
  const dstCtx = context(target);
  if (maxX < minX || maxY < minY) {
    dstCtx.drawImage(source, 0, 0, size, size);
    return;
  }
  const bw = maxX - minX + 1;
  const bh = maxY - minY + 1;
  const pad = 2;
  const avail = size - pad * 2;
  const scale = Math.min(avail / bw, avail / bh);
  const dw = Math.round(bw * scale);
  const dh = Math.round(bh * scale);
  const dx = Math.round((size - dw) / 2);
  const dy = Math.round((size - dh) / 2);
  dstCtx.drawImage(source, minX, minY, bw, bh, dx, dy, dw, dh);
}

/** Draws the portrait into `canvas`; false when `kind` has no artwork yet. */
export function drawPortrait(
  scene: Phaser.Scene,
  kind: EntityKind,
  owner: PlayerId,
  canvas: HTMLCanvasElement,
  upgraded = false,
): boolean {
  const frame = portraitFrame(scene, kind, owner, upgraded);
  if (frame) {
    const crop = portraitFrames.get(frame);
    drawFittedPortrait(crop, canvas);
    return true;
  }
  const painted = PRESENTATION[kind];
  if (!painted) return false;
  const scratch = document.createElement("canvas");
  scratch.width = scratch.height = painted.textureSize;
  painted.draw(context(scratch), TEAM_COLORS[owner]);
  drawFittedPortrait(scratch, canvas);
  return true;
}
