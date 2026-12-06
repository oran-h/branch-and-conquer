import type Phaser from "phaser";
import type { Battlefield } from "@bac/shared";
import { TILE_PIXELS } from "./metrics";

/**
 * The battlefield as seen from afar (#358): the ground and everything that
 * stands on it for good (rocks, trees, crystals, scenery), drawn once per
 * match at a few pixels per tile, blurred and dimmed. The fog layer shows
 * it outside the player's current sight, so the terrain stays readable
 * while nothing on it can be made out.
 *
 * Built once and on the CPU: nothing is filtered per frame, which matters
 * on the software WebGL the browser tests run on. Where the terrain itself
 * changes (a Bulldozer clears a rock), only the tiles around it are redrawn.
 */

/** Blur radius, in texture pixels, of each of the two box-blur passes. */
const BLUR_RADIUS = 2;
/** How much of each pixel's own colour is kept; the rest is the fog tint. */
export const FOG_KEEP = 0.58;
/** The blue-grey the terrain fades toward out of sight. */
export const FOG_TINT = [46, 56, 68] as const;

export interface Pixels {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

/** A horizontal then vertical box blur of `radius`, in place; edges clamp. */
export function boxBlur(pixels: Pixels, radius: number): void {
  const { data, width, height } = pixels;
  const copy = new Uint8ClampedArray(data.length);
  const pass = (from: Uint8ClampedArray, to: Uint8ClampedArray, dx: number) => {
    const length = dx ? width : height,
      lines = dx ? height : width;
    const at = (line: number, i: number) =>
      (dx ? line * width + i : i * width + line) * 4;
    for (let line = 0; line < lines; line++)
      for (let i = 0; i < length; i++)
        for (let c = 0; c < 4; c++) {
          let sum = 0;
          for (let k = -radius; k <= radius; k++) {
            const j = Math.max(0, Math.min(length - 1, i + k));
            sum += from[at(line, j) + c]!;
          }
          to[at(line, i) + c] = sum / (2 * radius + 1);
        }
  };
  pass(data, copy, 1);
  pass(copy, data, 0);
}

/** Fades every pixel toward the fog tint, keeping FOG_KEEP of its colour. */
export function dim(pixels: Pixels): void {
  const { data } = pixels;
  for (let o = 0; o < data.length; o += 4) {
    for (let c = 0; c < 3; c++)
      data[o + c] = data[o + c]! * FOG_KEEP + FOG_TINT[c]! * (1 - FOG_KEEP);
    data[o + 3] = 255;
  }
}

/** Draws one image game object into `c`, scaled from screen pixels by `k`. */
function drawImage(
  c: CanvasRenderingContext2D,
  image: Phaser.GameObjects.Image,
  k: number,
): void {
  if (!image.visible || image.alpha <= 0) return;
  const frame = image.frame,
    source = frame.source.image as CanvasImageSource;
  const w = image.displayWidth,
    h = image.displayHeight;
  c.globalAlpha = image.alpha;
  c.drawImage(
    source,
    frame.cutX,
    frame.cutY,
    frame.cutWidth,
    frame.cutHeight,
    (image.x - image.originX * w) * k,
    (image.y - image.originY * h) * k,
    w * k,
    h * k,
  );
  c.globalAlpha = 1;
}

/** A rectangle of whole tiles. */
export interface TileArea {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * The blurred, dimmed battlefield at `pixelsPerTile`: `ground` stretched over
 * the map, then `standing` (drawn in depth order, as on the field). `area`
 * limits it to some tiles, to redraw part of it; the blur clamps at the
 * area's edges, so a caller keeps only pixels at least a tile inside them.
 */
export function fogTerrain(
  map: Battlefield,
  pixelsPerTile: number,
  ground: Phaser.GameObjects.Image,
  standing: readonly Phaser.GameObjects.Image[],
  area: TileArea = { x: 0, y: 0, width: map.width, height: map.height },
): ImageData {
  const canvas = document.createElement("canvas");
  canvas.width = area.width * pixelsPerTile;
  canvas.height = area.height * pixelsPerTile;
  const c = canvas.getContext("2d", { willReadFrequently: true })!;
  c.imageSmoothingEnabled = true;
  c.imageSmoothingQuality = "high";
  c.translate(-area.x * pixelsPerTile, -area.y * pixelsPerTile);
  const k = pixelsPerTile / TILE_PIXELS;
  c.drawImage(
    ground.frame.source.image as CanvasImageSource,
    0,
    0,
    map.width * pixelsPerTile,
    map.height * pixelsPerTile,
  );
  for (const image of [...standing].sort((a, b) => a.depth - b.depth))
    drawImage(c, image, k);
  const pixels = c.getImageData(0, 0, canvas.width, canvas.height);
  boxBlur(pixels, BLUR_RADIUS);
  boxBlur(pixels, BLUR_RADIUS);
  dim(pixels);
  return pixels;
}
