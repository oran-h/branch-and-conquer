import type Phaser from "phaser";
import type { GameState } from "@bac/shared";
import { TILE_PIXELS } from "./metrics";

/** Unexplored ground on the minimap: the clouds' darkest shade. */
export const SHROUD_COLOR = "#242c34";
/**
 * Above every terrain and entity sprite (their depth is their screen y), and
 * below the overlays that carry selection, orders and placement feedback.
 */
export const SHROUD_DEPTH = 9000;
const TEXTURE = "shroud-clouds";

/** Texture pixels per tile; the image is scaled up to the battlefield. */
export const CLOUD_PIXELS_PER_TILE = 10;
/**
 * How far into the shroud, in tiles, the clouds take to thicken from clear
 * to solid. Measured from explored ground up to EDGE_REACH tiles away, so the
 * fade follows a rounded distance rather than the tiles' square outline.
 * Explored tiles are never clouded.
 */
const EDGE = 1.55;
const EDGE_REACH = 2;
/**
 * Cloud shades, dark to light: atmospheric tactical blue-slate mist, never green.
 * Opaque, so the shroud still blocks the view; deep enough to harmonize with
 * the unified PBR battlefield lighting.
 */
export const CLOUD_DARK = [36, 44, 52] as const,
  CLOUD_LIGHT = [104, 114, 128] as const;

/** A fixed hash of a lattice point to [0, 1): the same clouds every match. */
function lattice(x: number, y: number): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Smooth value noise at a point in lattice units. */
function noise(x: number, y: number): number {
  const x0 = Math.floor(x),
    y0 = Math.floor(y);
  const fx = x - x0,
    fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx),
    sy = fy * fy * (3 - 2 * fy);
  const top = lattice(x0, y0) + (lattice(x0 + 1, y0) - lattice(x0, y0)) * sx;
  const bottom =
    lattice(x0, y0 + 1) + (lattice(x0 + 1, y0 + 1) - lattice(x0, y0 + 1)) * sx;
  return top + (bottom - top) * sy;
}

/**
 * Billowing clouds: noise at a point in tiles, 0 to 1. Mostly broad, gentle
 * shapes with a little fine detail, so the clouds look soft, not dense.
 */
export function cloudDensity(x: number, y: number): number {
  return (
    noise(x / 3.6, y / 3.6) * 0.65 +
    noise(x / 1.5 + 17, y / 1.5 + 31) * 0.27 +
    noise(x / 0.6 + 53, y / 0.6 + 7) * 0.08
  );
}

/**
 * Cloud cover at a point inside tile (tileX, tileY), from 0 to 1. `u` and `v`
 * are the point's position within the tile, from 0 to 1. Explored tiles have
 * no cover at all, so nothing visible is ever dimmed; unexplored ground is
 * solid cloud except within EDGE tiles of explored ground, where the clouds
 * thin out, with a little wobble so the edge looks wispy.
 */
export function cloudCover(
  explored: (x: number, y: number) => boolean,
  tileX: number,
  tileY: number,
  u: number,
  v: number,
): number {
  if (explored(tileX, tileY)) return 0;
  // Distance, in tiles, to the nearest explored tile within reach.
  let distance = Infinity;
  for (let dy = -EDGE_REACH; dy <= EDGE_REACH; dy++)
    for (let dx = -EDGE_REACH; dx <= EDGE_REACH; dx++) {
      if ((dx || dy) && explored(tileX + dx, tileY + dy)) {
        const ox = dx < 0 ? u - dx - 1 : dx > 0 ? dx - u : 0,
          oy = dy < 0 ? v - dy - 1 : dy > 0 ? dy - v : 0;
        distance = Math.min(distance, Math.hypot(ox, oy));
      }
    }
  if (distance === Infinity) return 1;
  const wobble = (cloudDensity(tileX + u, tileY + v) - 0.5) * 0.3;
  const t = Math.max(0, Math.min(1, (distance + wobble) / EDGE));
  return t * t * (3 - 2 * t);
}

/**
 * Covers the player's unexplored tiles with soft, opaque clouds. Exploration
 * is permanent, so each redraw repaints only the tiles that changed and their
 * neighbours. Drawing only: what is explored comes from the simulation
 * (`state.explored`), and hidden units and crystal fields are already left out
 * of the drawn (observed) state, so the clouds only cover terrain.
 */
export class ShroudRenderer {
  private texture: Phaser.Textures.CanvasTexture | null = null;
  private image: Phaser.GameObjects.Image | null = null;
  private pixels: ImageData | null = null;
  private previous: number[] | null = null;
  private drawn = -1;

  constructor(private readonly scene: Phaser.Scene) {}

  render(state: GameState): void {
    const explored = state.explored[0],
      { width, height } = state.map;
    let count = 0;
    for (const tile of explored) count += tile;
    if (count === this.drawn) return;
    this.drawn = count;
    this.ensureTexture(width, height);
    const previous = this.previous;
    const dirty = new Set<number>();
    for (let i = 0; i < width * height; i++) {
      if (previous && previous[i] === explored[i]) continue;
      const x = i % width,
        y = Math.floor(i / width);
      // A tile's change moves the cloud edge of every tile within reach.
      for (let dy = -EDGE_REACH; dy <= EDGE_REACH; dy++)
        for (let dx = -EDGE_REACH; dx <= EDGE_REACH; dx++) {
          const nx = x + dx,
            ny = y + dy;
          if (nx >= 0 && ny >= 0 && nx < width && ny < height)
            dirty.add(ny * width + nx);
        }
    }
    const isExplored = (x: number, y: number) =>
      x >= 0 && y >= 0 && x < width && y < height
        ? explored[y * width + x] === 1
        : false;
    for (const i of dirty)
      paintCloudTile(
        this.pixels!,
        isExplored,
        i % width,
        Math.floor(i / width),
      );
    this.previous = [...explored];
    this.texture!.getContext().putImageData(this.pixels!, 0, 0);
    this.texture!.refresh();
  }

  /** A new match starts with a fresh shroud. */
  reset(): void {
    this.drawn = -1;
    this.previous = null;
  }

  private ensureTexture(width: number, height: number): void {
    const w = width * CLOUD_PIXELS_PER_TILE,
      h = height * CLOUD_PIXELS_PER_TILE;
    if (this.texture?.width === w && this.texture.height === h) return;
    this.image?.destroy();
    if (this.scene.textures.exists(TEXTURE))
      this.scene.textures.remove(TEXTURE);
    this.texture = this.scene.textures.createCanvas(TEXTURE, w, h)!;
    // Smooth, not blocky, when scaled up to the battlefield.
    this.texture.setFilter(0 as Phaser.Textures.FilterMode);
    this.pixels = this.texture.getContext().createImageData(w, h);
    this.image = this.scene.add
      .image(0, 0, TEXTURE)
      .setOrigin(0)
      .setScale(TILE_PIXELS / CLOUD_PIXELS_PER_TILE)
      .setDepth(SHROUD_DEPTH);
    this.previous = null;
  }
}

/**
 * Paints one tile of the shroud texture (CLOUD_PIXELS_PER_TILE pixels a side)
 * into `pixels`, which covers the whole map. It reads only which tiles are
 * explored and the tile's position, never the map's terrain, so every map
 * gets the same clouds.
 */
export function paintCloudTile(
  pixels: ImageData,
  explored: (x: number, y: number) => boolean,
  tileX: number,
  tileY: number,
): void {
  const data = pixels.data,
    stride = pixels.width,
    n = CLOUD_PIXELS_PER_TILE;
  for (let py = 0; py < n; py++)
    for (let px = 0; px < n; px++) {
      const u = (px + 0.5) / n,
        v = (py + 0.5) / n;
      const cover = cloudCover(explored, tileX, tileY, u, v);
      const shade = cloudDensity(tileX + u, tileY + v);
      const o = ((tileY * n + py) * stride + tileX * n + px) * 4;
      data[o] = CLOUD_DARK[0] + (CLOUD_LIGHT[0] - CLOUD_DARK[0]) * shade;
      data[o + 1] = CLOUD_DARK[1] + (CLOUD_LIGHT[1] - CLOUD_DARK[1]) * shade;
      data[o + 2] = CLOUD_DARK[2] + (CLOUD_LIGHT[2] - CLOUD_DARK[2]) * shade;
      data[o + 3] = Math.round(255 * cover);
    }
}
