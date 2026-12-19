import type Phaser from "phaser";
import type { GameState } from "@bac/shared";
import { connectedTerritory } from "@bac/simulation";
import { settings, type TerritoryDisplay } from "../settings";
import { TEAM_COLORS } from "../art/entity-textures";
import { TILE_PIXELS } from "./metrics";

/**
 * The territory border (#365, #950), drawn from the observed state. Default
 * presentation is contour-first: a thin team edge, almost no fill wash, and a
 * restrained capture cue — subordinate to terrain, water and units.
 */

/** Texture pixels per tile; the image is scaled up to the battlefield. */
export const TERRITORY_PIXELS_PER_TILE = 8;
/** Opacity of the tint over a player's territory (standard, calm). */
export const TERRITORY_TINT_ALPHA = 0.045;
/** Opacity of the line along the border. */
export const TERRITORY_BORDER_ALPHA = 0.52;
/** Width of the line, in texture pixels, on the owned side of the border. */
export const TERRITORY_BORDER_PIXELS = 1;
/** Opacity of the tint over own territory cut off from the headquarters. */
export const TERRITORY_DISCONNECTED_TINT_ALPHA = 0.02;
/** On and off length, in texture pixels, of the dashed border of cut-off ground. */
export const TERRITORY_DASH_PIXELS = 2;
/** Opacity of the territory tint on the minimap (stronger than the battlefield). */
export const MINIMAP_TERRITORY_ALPHA = 0.32;
/**
 * Above the ground texture and roads (depth 0) and below the Vantage markers
 * (2); scenery and entities are drawn at their screen y, far above.
 */
export const TERRITORY_DEPTH = 1;
const TEXTURE = "territory";

const rgb = (hex: string): [number, number, number] => [
  parseInt(hex.slice(1, 3), 16),
  parseInt(hex.slice(3, 5), 16),
  parseInt(hex.slice(5, 7), 16),
];
const COLORS = [rgb(TEAM_COLORS[0]), rgb(TEAM_COLORS[1])] as const;
const PHASER_COLORS = [
  parseInt(TEAM_COLORS[0].slice(1), 16),
  parseInt(TEAM_COLORS[1].slice(1), 16),
] as const;

/** Paint alphas for a display mode; contextual play slightly strengthens edges. */
export function territoryPaintAlphas(
  mode: TerritoryDisplay,
  contextual: boolean,
): { tint: number; cutTint: number; border: number } {
  if (mode === "minimal")
    return {
      tint: 0,
      cutTint: 0,
      border: contextual ? 0.62 : 0.42,
    };
  return {
    tint: contextual ? 0.07 : TERRITORY_TINT_ALPHA,
    cutTint: contextual
      ? TERRITORY_DISCONNECTED_TINT_ALPHA + 0.01
      : TERRITORY_DISCONNECTED_TINT_ALPHA,
    border: contextual ? 0.68 : TERRITORY_BORDER_ALPHA,
  };
}

/**
 * Whether the battlefield should emphasize territory right now. Callers pass
 * `placing` so this module stays free of input / session imports.
 */
export function territoryContextual(
  state: GameState,
  placing = false,
): boolean {
  if (placing) return true;
  const progress = state.territory?.progress;
  if (!progress) return false;
  for (let i = 0; i < progress.length; i++) if (progress[i] !== 0) return true;
  return false;
}

/** Tiles to repaint: every tile whose owner changed, plus its 4 neighbours. */
export function dirtyTiles(
  previous: readonly number[] | null,
  owner: readonly number[],
  width: number,
  height: number,
): Set<number> {
  const dirty = new Set<number>();
  for (let i = 0; i < owner.length; i++) {
    if (previous && previous[i] === owner[i]) continue;
    dirty.add(i);
    if (!previous) continue;
    const x = i % width,
      y = Math.floor(i / width);
    if (x > 0) dirty.add(i - 1);
    if (x < width - 1) dirty.add(i + 1);
    if (y > 0) dirty.add(i - width);
    if (y < height - 1) dirty.add(i + width);
  }
  return dirty;
}

/**
 * Paints one tile into `pixels`: transparent for neutral ground, a faint team
 * tint for owned ground, and a border strip along each side whose neighbour
 * has another owner. The map edge is not a border. Cut-off own ground uses a
 * lighter tint and a dashed border.
 */
export function paintTerritoryTile(
  pixels: ImageData,
  owner: readonly number[],
  width: number,
  height: number,
  tileX: number,
  tileY: number,
  cut?: Uint8Array,
  alphas: { tint: number; cutTint: number; border: number } = {
    tint: TERRITORY_TINT_ALPHA,
    cutTint: TERRITORY_DISCONNECTED_TINT_ALPHA,
    border: TERRITORY_BORDER_ALPHA,
  },
): void {
  const n = TERRITORY_PIXELS_PER_TILE,
    stride = pixels.width,
    data = pixels.data;
  const i = tileY * width + tileX;
  const own = owner[i] ?? -1;
  const dashed = cut?.[i] === 1;
  const differs = (dx: number, dy: number) => {
    const x = tileX + dx,
      y = tileY + dy;
    if (x < 0 || y < 0 || x >= width || y >= height) return false;
    return owner[y * width + x] !== own;
  };
  const west = differs(-1, 0),
    east = differs(1, 0),
    north = differs(0, -1),
    south = differs(0, 1);
  const tint = Math.round((dashed ? alphas.cutTint : alphas.tint) * 255),
    line = Math.round(alphas.border * 255),
    edge = TERRITORY_BORDER_PIXELS;
  const on = (along: number) =>
    !dashed || Math.floor(along / TERRITORY_DASH_PIXELS) % 2 === 0;
  const color = own === 0 || own === 1 ? COLORS[own] : null;
  for (let py = 0; py < n; py++)
    for (let px = 0; px < n; px++) {
      const o = ((tileY * n + py) * stride + tileX * n + px) * 4;
      if (!color) {
        data[o + 3] = 0;
        continue;
      }
      const border =
        (west && px < edge && on(py)) ||
        (east && px >= n - edge && on(py)) ||
        (north && py < edge && on(px)) ||
        (south && py >= n - edge && on(px));
      data[o] = color[0];
      data[o + 1] = color[1];
      data[o + 2] = color[2];
      data[o + 3] = border ? line : tint;
    }
}

/**
 * Capture-cue phase from 0 to 1. With reduced motion the outline stays still.
 */
export function stripePhase(timeMs: number, reducedMotion: boolean): number {
  return reducedMotion ? 0 : (timeMs / 1800) % 1;
}

/** A cheap fingerprint of the owners, to skip redraws when nothing changed. */
export function territorySignature(owner: readonly number[]): number {
  let signature = 0;
  for (let i = 0; i < owner.length; i++)
    signature = (signature + (i + 1) * ((owner[i] ?? -1) + 2)) % 2147483647;
  return signature;
}

export class TerritoryRenderer {
  private texture: Phaser.Textures.CanvasTexture | null = null;
  private image: Phaser.GameObjects.Image | null = null;
  private pixels: ImageData | null = null;
  private previous: number[] | null = null;
  private pulse: Phaser.GameObjects.Graphics | null = null;
  private lastMode: TerritoryDisplay | null = null;
  private lastContextual = false;

  constructor(private readonly scene: Phaser.Scene) {}

  render(state: GameState, placing = false): void {
    const territory = state.territory;
    if (!territory) return;
    const mode = settings().territoryDisplay;
    const contextual = territoryContextual(state, placing);
    const { width, height } = state.map;
    if (mode === "hidden") {
      this.image?.setVisible(false);
      this.pulse?.clear().setVisible(false);
      this.lastMode = mode;
      this.lastContextual = contextual;
      this.previous = null;
      return;
    }
    this.ensureTexture(width, height);
    this.image?.setVisible(true);
    this.pulse?.setVisible(true);
    const connected = connectedTerritory(state, 0);
    const cut = Uint8Array.from(territory.owner, (o, i) =>
      o === 0 && connected[i] === 0 ? 1 : 0,
    );
    const looks = territory.owner.map((o, i) => o * 2 + (cut[i] ?? 0));
    const styleChanged =
      mode !== this.lastMode || contextual !== this.lastContextual;
    const dirty = styleChanged
      ? new Set(Array.from({ length: width * height }, (_, i) => i))
      : dirtyTiles(this.previous, looks, width, height);
    const alphas = territoryPaintAlphas(mode, contextual);
    if (dirty.size > 0) {
      for (const i of dirty)
        paintTerritoryTile(
          this.pixels!,
          territory.owner,
          width,
          height,
          i % width,
          Math.floor(i / width),
          cut,
          alphas,
        );
      this.previous = looks;
      this.lastMode = mode;
      this.lastContextual = contextual;
      this.texture!.getContext().putImageData(this.pixels!, 0, 0);
      this.texture!.refresh();
    }
    this.drawCaptureCues(territory.progress, width);
  }

  /** Hides the legacy tile-territory layer when Strategic Objectives are active. */
  hide(): void {
    this.image?.setVisible(false);
    this.pulse?.clear().setVisible(false);
  }

  /** A new match starts with a fresh border. */
  reset(): void {
    this.previous = null;
    this.lastMode = null;
  }

  /**
   * Contested tiles get a soft inset outline in the capturing side's color —
   * enough to read capture without diagonal stripes washing the ground.
   */
  private drawCaptureCues(progress: readonly number[], width: number): void {
    const g = (this.pulse ??= this.scene.add
      .graphics()
      .setDepth(TERRITORY_DEPTH + 0.5));
    g.clear();
    if (settings().territoryDisplay === "hidden") return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const phase = stripePhase(this.scene.time.now, still);
    const pulse = still ? 0.35 : 0.22 + 0.2 * Math.sin(phase * Math.PI * 2);
    const t = TILE_PIXELS;
    const inset = Math.max(2, Math.round(t * 0.12));
    for (let i = 0; i < progress.length; i++) {
      const p = progress[i] ?? 0;
      if (p === 0) continue;
      const x = (i % width) * t,
        y = Math.floor(i / width) * t;
      g.lineStyle(2, PHASER_COLORS[p > 0 ? 0 : 1], pulse);
      g.strokeRect(x + inset, y + inset, t - inset * 2, t - inset * 2);
    }
  }

  private ensureTexture(width: number, height: number): void {
    const n = TERRITORY_PIXELS_PER_TILE,
      w = width * n,
      h = height * n;
    if (this.texture?.width === w && this.texture.height === h) return;
    this.image?.destroy();
    if (this.scene.textures.exists(TEXTURE))
      this.scene.textures.remove(TEXTURE);
    this.texture = this.scene.textures.createCanvas(TEXTURE, w, h)!;
    this.texture.setFilter(1 as Phaser.Textures.FilterMode);
    this.pixels = this.texture.getContext().createImageData(w, h);
    this.image = this.scene.add
      .image(0, 0, TEXTURE)
      .setName(TEXTURE)
      .setOrigin(0)
      .setScale(TILE_PIXELS / n)
      .setDepth(TERRITORY_DEPTH);
    this.previous = null;
  }
}
