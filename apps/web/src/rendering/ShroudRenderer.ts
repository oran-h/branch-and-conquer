import type Phaser from "phaser";
import type { GameState } from "@bac/shared";
import { TILE_PIXELS } from "./metrics";
import { sightOf } from "@bac/simulation";
import { fogTerrain } from "./fog-terrain";

/**
 * Ground out of sight on the minimap with live sight (#358): a translucent
 * blue-grey wash, so the terrain stays readable under it.
 */
export const SHROUD_COLOR = "rgba(34, 42, 54, 0.58)";
/** Unexplored ground on the minimap without live sight: the clouds' darkest shade. */
export const CLOUD_SHROUD_COLOR = "#242c34";
/**
 * Cloud shades, dark to light, for the permanent shroud (#313): atmospheric
 * tactical blue-slate mist, never green. Opaque, so the shroud still blocks
 * the view; deep enough to harmonize with the unified PBR battlefield
 * lighting.
 */
export const CLOUD_DARK = [36, 44, 52] as const,
  CLOUD_LIGHT = [104, 114, 128] as const;
/** How opaque a remembered enemy building is drawn: a faded ghost (#358). */
export const REMEMBERED_ALPHA = 0.45;
/**
 * Above every terrain and entity sprite (their depth is their screen y), and
 * below the overlays that carry selection, orders and placement feedback.
 */
export const SHROUD_DEPTH = 9000;
const TEXTURE = "shroud-fog";

/** Texture pixels per tile; the image is scaled up to the battlefield. */
export const CLOUD_PIXELS_PER_TILE = 10;
/**
 * How far out of sight, in tiles, the fog takes to thicken from clear to
 * solid. Measured from tiles in sight up to EDGE_REACH tiles away, so the
 * fade follows a rounded distance rather than the tiles' square outline.
 * Tiles in sight are never fogged.
 */
const EDGE = 1.55;
const EDGE_REACH = 2;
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
 * Fog cover at a point inside tile (tileX, tileY), from 0 to 1. `u` and `v`
 * are the point's position within the tile, from 0 to 1. `clear` tells which
 * tiles are in sight: they have no cover at all, so nothing in sight is ever
 * dimmed; other ground is solid fog except within EDGE tiles of a clear one,
 * where the fog thins out, with a little wobble so the edge looks wispy.
 * (From #313's cloud shroud, which measured it from explored ground.)
 */
export function cloudCover(
  clear: (x: number, y: number) => boolean,
  tileX: number,
  tileY: number,
  u: number,
  v: number,
): number {
  if (clear(tileX, tileY)) return 0;
  // Distance, in tiles, to the nearest clear tile within reach.
  let distance = Infinity;
  for (let dy = -EDGE_REACH; dy <= EDGE_REACH; dy++)
    for (let dx = -EDGE_REACH; dx <= EDGE_REACH; dx++) {
      if ((dx || dy) && clear(tileX + dx, tileY + dy)) {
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
 * With live sight (#358), covers the battlefield outside the player's
 * current sight with a blurred, dimmed copy of the terrain (`fogTerrain`),
 * fading out along a soft, rounded edge into the ground in sight. Without
 * it, sight is every explored tile, and the rest is covered with #313's
 * opaque clouds instead, so unexplored terrain stays hidden. The terrain stays readable
 * everywhere, while nothing standing out of sight can be made out; hidden
 * enemies are already left out of the drawn (observed) state.
 *
 * Sight changes every tick as units move, so each redraw compares it with
 * the last and repaints only the tiles whose cover can have changed, and the
 * blurred copy around any tile whose terrain changed (a cleared rock).
 * Drawing only: what is in sight comes from the simulation (`sightOf`).
 */
export class ShroudRenderer {
  private texture: Phaser.Textures.CanvasTexture | null = null;
  private image: Phaser.GameObjects.Image | null = null;
  private pixels: ImageData | null = null;
  /** The blurred terrain, built on the first frame of a match. */
  private terrain: ImageData | null = null;
  /** The map's terrain tiles as the blurred copy shows them. */
  private painted: number[] | null = null;
  private previous: number[] | null = null;
  /** Whether the texture shows blurred terrain (live sight) or clouds. */
  private live: boolean | null = null;

  /**
   * `sources` gives the ground image and everything standing on it for
   * good, drawn into the blurred copy once their first frame is set up.
   */
  constructor(
    private readonly scene: Phaser.Scene,
    private readonly sources: () => {
      ground: Phaser.GameObjects.Image;
      standing: Phaser.GameObjects.Image[];
    },
  ) {}

  render(state: GameState): void {
    const visible = sightOf(state, 0),
      { width, height, terrain } = state.map;
    const live = state.liveSight === true;
    if (live !== this.live) {
      this.reset();
      this.live = live;
    }
    const previous = this.previous;
    // Tiles whose terrain changed since the blurred copy was drawn: the
    // map is public, so a cleared rock leaves the fog's copy too.
    const changed: number[] = [];
    if (live && this.painted && this.painted.length === terrain.length)
      for (let i = 0; i < terrain.length; i++)
        if (this.painted[i] !== terrain[i]) changed.push(i);
    if (!changed.length && previous && previous.length === visible.length) {
      let same = true;
      for (let i = 0; i < visible.length && same; i++)
        same = previous[i] === visible[i];
      if (same) return;
    }
    this.ensureTexture(state, live);
    const dirty = new Set<number>();
    for (const i of changed)
      this.redrawTerrain(state, i % width, Math.floor(i / width), dirty);
    for (let i = 0; i < width * height; i++) {
      if (this.previous && this.previous[i] === visible[i]) continue;
      const x = i % width,
        y = Math.floor(i / width);
      // A tile's change moves the fog edge of every tile within reach.
      for (let dy = -EDGE_REACH; dy <= EDGE_REACH; dy++)
        for (let dx = -EDGE_REACH; dx <= EDGE_REACH; dx++) {
          const nx = x + dx,
            ny = y + dy;
          if (nx >= 0 && ny >= 0 && nx < width && ny < height)
            dirty.add(ny * width + nx);
        }
    }
    const inSight = (x: number, y: number) =>
      x >= 0 && y >= 0 && x < width && y < height
        ? visible[y * width + x] === 1
        : false;
    for (const i of dirty)
      if (live)
        paintFogTile(
          this.pixels!,
          this.terrain!,
          inSight,
          i % width,
          Math.floor(i / width),
        );
      else
        paintCloudTile(this.pixels!, inSight, i % width, Math.floor(i / width));
    this.previous = [...visible];
    this.texture!.getContext().putImageData(this.pixels!, 0, 0);
    this.texture!.refresh();
  }

  /**
   * A new match, or a new terrain style, starts with a fresh fog and a fresh
   * copy of the terrain.
   */
  reset(): void {
    this.previous = null;
    this.terrain = null;
    this.painted = null;
  }

  /**
   * Redraws the blurred copy around one tile whose terrain changed, and
   * marks the fog there to repaint. A rock or tree drawn on the tile reaches
   * into its neighbours, so they are redrawn too, from an area one tile
   * wider still so the blur at their edge is the same as everywhere else.
   */
  private redrawTerrain(
    state: GameState,
    tileX: number,
    tileY: number,
    dirty: Set<number>,
  ): void {
    const map = state.map,
      n = CLOUD_PIXELS_PER_TILE;
    const clamp = (x0: number, y0: number, x1: number, y1: number) => {
      const x = Math.max(0, x0),
        y = Math.max(0, y0);
      return {
        x,
        y,
        width: Math.min(map.width - 1, x1) - x + 1,
        height: Math.min(map.height - 1, y1) - y + 1,
      };
    };
    const inner = clamp(tileX - 1, tileY - 1, tileX + 1, tileY + 1),
      outer = clamp(tileX - 2, tileY - 2, tileX + 2, tileY + 2);
    const { ground, standing } = this.sources();
    const patch = fogTerrain(map, n, ground, standing, outer);
    const terrain = this.terrain!,
      rowPixels = inner.width * n;
    for (let py = 0; py < inner.height * n; py++) {
      const from =
        ((inner.y - outer.y) * n + py) * patch.width + (inner.x - outer.x) * n;
      const to = (inner.y * n + py) * terrain.width + inner.x * n;
      terrain.data.set(
        patch.data.subarray(from * 4, (from + rowPixels) * 4),
        to * 4,
      );
    }
    for (let y = inner.y; y < inner.y + inner.height; y++)
      for (let x = inner.x; x < inner.x + inner.width; x++)
        dirty.add(y * map.width + x);
    this.painted![tileY * map.width + tileX] =
      map.terrain[tileY * map.width + tileX]!;
  }

  private ensureTexture(state: GameState, live: boolean): void {
    const { width, height } = state.map;
    const w = width * CLOUD_PIXELS_PER_TILE,
      h = height * CLOUD_PIXELS_PER_TILE;
    // Clouds never show the terrain, so they need no blurred copy of it.
    if (
      live &&
      (!this.terrain || this.terrain.width !== w || this.terrain.height !== h)
    ) {
      const { ground, standing } = this.sources();
      this.terrain = fogTerrain(
        state.map,
        CLOUD_PIXELS_PER_TILE,
        ground,
        standing,
      );
      this.painted = [...state.map.terrain];
      this.previous = null;
    }
    if (this.texture?.width === w && this.texture.height === h) return;
    this.image?.destroy();
    if (this.scene.textures.exists(TEXTURE))
      this.scene.textures.remove(TEXTURE);
    this.texture = this.scene.textures.createCanvas(TEXTURE, w, h)!;
    // Smooth, not blocky, when scaled up to the battlefield: part of the blur.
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
 * Paints one tile of the fog texture (CLOUD_PIXELS_PER_TILE pixels a side)
 * into `pixels`, which covers the whole map: the blurred terrain's colour,
 * as opaque as the fog cover there. `terrain` has the same size as `pixels`.
 */
export function paintFogTile(
  pixels: ImageData,
  terrain: Pick<ImageData, "data">,
  inSight: (x: number, y: number) => boolean,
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
      const cover = cloudCover(inSight, tileX, tileY, u, v);
      const o = ((tileY * n + py) * stride + tileX * n + px) * 4;
      data[o] = terrain.data[o]!;
      data[o + 1] = terrain.data[o + 1]!;
      data[o + 2] = terrain.data[o + 2]!;
      data[o + 3] = Math.round(255 * cover);
    }
}

/**
 * Paints one tile of the permanent shroud's clouds (#313) into `pixels`, as
 * `paintFogTile` does for live sight. It reads only which tiles are explored
 * and the tile's position, never the map's terrain, so every map gets the
 * same clouds.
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
