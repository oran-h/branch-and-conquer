import type Phaser from "phaser";
import type { Entity } from "@bac/shared";
import { PRESENTATION } from "../art/presentation";
import { entitySheet } from "../art/units3d";

type Graphics = Phaser.GameObjects.Graphics;

/** Scorched top of a badly damaged sprite. */
const SCORCHED = 0x6f665e;

/**
 * At most this many damaged entities get the full fire each frame; the rest
 * are only scorched and cracked. Each full fire costs CPU every frame, and a
 * large fight could otherwise take the whole frame budget.
 */
export const FULL_FIRE_LIMIT = 8;

/**
 * True when an entity should be drawn with battle damage: a kind with
 * `damageMarks`, finished (not a construction site), alive and at one third
 * of its maximum health or less.
 */
export function showsDamage(
  entity: Pick<Entity, "kind" | "health" | "maxHealth" | "construction">,
): boolean {
  return (
    !!PRESENTATION[entity.kind].damageMarks &&
    entity.construction <= 0 &&
    entity.health > 0 &&
    entity.health * 3 <= entity.maxHealth
  );
}

type Burning = Pick<
  Entity,
  "id" | "kind" | "health" | "maxHealth" | "construction" | "x" | "y"
>;

/** A rectangle in world units, such as the camera's view. */
export interface WorldRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * The damaged entities that get the full fire, at most `limit`: those in the
 * view first, then the most damaged, then the oldest (lowest id), so the
 * choice is stable from frame to frame.
 */
export function fullFires(
  entities: readonly Burning[],
  view: WorldRect | undefined,
  limit = FULL_FIRE_LIMIT,
): Set<number> {
  const visible = (e: Burning) =>
    !view ||
    (e.x >= view.x &&
      e.x <= view.x + view.width &&
      e.y >= view.y &&
      e.y <= view.y + view.height);
  return new Set(
    entities
      .filter(showsDamage)
      .map((e) => ({
        e,
        seen: visible(e) ? 0 : 1,
        share: e.health / e.maxHealth,
      }))
      .sort((a, b) => a.seen - b.seen || a.share - b.share || a.e.id - b.e.id)
      .slice(0, limit)
      .map(({ e }) => e.id),
  );
}

/** What the last frame drew with damage, for development checks. */
export interface DrawnDamage {
  id: number;
  /** Whether it got the full fire (see `FULL_FIRE_LIMIT`). */
  full: boolean;
  /** Depth of its damage layer and of its sprite. */
  depth: number;
  spriteDepth: number;
}

let lastDrawn: readonly DrawnDamage[] = [];

/** The entities drawn with damage in the last frame (development checks). */
export function drawnDamage(): readonly DrawnDamage[] {
  return lastDrawn;
}

/** A stable pseudo-random number in [0, 1) for a seed: no `Math.random`. */
function hash(seed: number): number {
  const value = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return value - Math.floor(value);
}

/**
 * A soft disc: stacked circles, each adding a little opacity, so the edge
 * fades out like a radial gradient instead of ending in a hard line.
 */
function soft(
  g: Graphics,
  x: number,
  y: number,
  radius: number,
  color: number,
  alpha: number,
  rings: number,
): void {
  for (let ring = 0; ring < rings; ring++) {
    g.fillStyle(color, alpha / rings);
    g.fillCircle(x, y, radius * (1 - (ring / rings) * 0.7));
  }
}

/** A tongue of flame: round at its base, narrowing and swaying to a tip. */
function tongue(
  g: Graphics,
  x: number,
  y: number,
  height: number,
  width: number,
  sway: number,
): void {
  const steps = 5,
    left: { x: number; y: number }[] = [],
    right: { x: number; y: number }[] = [];
  for (let step = 0; step <= steps; step++) {
    const t = step / steps,
      base = t < 0.2 ? 0.7 + t * 1.5 : 1,
      half = width * Math.sin(Math.PI * (0.5 + 0.5 * t)) ** 0.7 * base,
      offset = sway * t * t,
      py = y - height * t;
    left.push({ x: x - half + offset, y: py });
    right.unshift({ x: x + half + offset, y: py });
  }
  // Phaser reads only x and y of each point.
  g.fillPoints([...left, ...right] as Phaser.Math.Vector2[], true);
}

/** Flame colors from the outer edge to the white-hot core. */
const FLAME = [
  { color: 0xc23812, alpha: 0.9, scale: 1 },
  { color: 0xf7a23a, alpha: 0.95, scale: 0.62 },
  { color: 0xfff1c4, alpha: 1, scale: 0.32 },
];

interface Spot {
  x: number;
  y: number;
  /** Flame height in pixels. */
  height: number;
  seed: number;
}

/**
 * A breach in the armor under a fire: a ragged dark hole with a glowing rim,
 * mostly hidden by the flames.
 */
function breach(g: Graphics, spot: Spot): void {
  const points: { x: number; y: number }[] = [],
    radius = spot.height * 0.24;
  for (let corner = 0; corner < 6; corner++) {
    const angle = (corner / 6) * Math.PI * 2,
      r = radius * (0.65 + hash(spot.seed + corner) * 0.5);
    points.push({
      x: spot.x + Math.cos(angle) * r,
      y: spot.y + Math.sin(angle) * r * 0.55,
    });
  }
  g.fillStyle(0x0d0907, 0.9);
  g.fillPoints(points as Phaser.Math.Vector2[], true);
  g.lineStyle(1, 0xff7a24, 0.8);
  g.strokePoints(points as Phaser.Math.Vector2[], true);
}

function fire(
  g: Graphics,
  add: Graphics,
  spot: Spot,
  time: number,
  reduced: boolean,
): void {
  const { x, y, seed } = spot,
    pulse = reduced ? 1 : 0.85 + 0.15 * Math.sin(time * 1.1 + seed);
  // Light on the ground and the hull around the fire.
  soft(
    add,
    x,
    y - spot.height * 0.3,
    spot.height * 1.8,
    0xff5a14,
    0.16 * pulse,
    3,
  );
  // A main lick and a smaller one beside it, each with its own rhythm.
  for (let lick = 0; lick < 2; lick++) {
    const s = seed + lick * 5.7,
      side = hash(seed + 4) > 0.5 ? 1 : -1,
      offset = lick * side * spot.height * 0.3,
      flicker = reduced
        ? 0.9
        : 0.7 +
          0.18 * Math.sin(time * (1.3 + hash(s + 1)) + s) +
          0.12 * Math.sin(time * 3.1 + s * 2),
      h = spot.height * (lick === 0 ? 1 : 0.65) * flicker,
      sway =
        (reduced ? 0 : Math.sin(time * 0.6 + s) * spot.height * 0.3) *
        (lick === 0 ? 1 : -0.7);
    for (const layer of FLAME) {
      g.fillStyle(layer.color, layer.alpha);
      tongue(
        g,
        x + offset,
        y,
        h * layer.scale,
        h * 0.32 * layer.scale,
        sway * layer.scale,
      );
    }
    // The hot core also adds light, so it glows instead of looking painted.
    if (lick === 0) {
      add.fillStyle(0xffd27a, 0.35);
      tongue(add, x, y, h * 0.45, h * 0.14, sway * 0.45);
    }
  }
  if (reduced) return;
  // A few embers that rise, drift and fade.
  for (let ember = 0; ember < 3; ember++) {
    const phase = (time * 0.035 + hash(seed + ember * 7)) % 1,
      ex =
        x +
        (hash(seed + ember) - 0.5) * spot.height * 0.7 +
        Math.sin(phase * 7 + ember) * 3 +
        phase * 6,
      ey = y - spot.height * 0.6 - phase * spot.height * 2.4;
    add.fillStyle(0xffc060, 0.9 * (1 - phase));
    add.fillCircle(ex, ey, 1.2 * (1 - phase) + 0.5);
  }
}

/**
 * Soft smoke that leaves a fire dark and dense, then spreads, lightens and
 * drifts with the wind (to the right) as it rises.
 */
function smoke(g: Graphics, spot: Spot, size: number, time: number): void {
  const puffs = 6;
  for (let puff = 0; puff < puffs; puff++) {
    const phase = (time * 0.016 + puff / puffs + hash(spot.seed) * 0.3) % 1,
      fadeIn = Math.min(1, phase * 5),
      grey = Math.round(0x22 + phase * 0x50),
      shade = (grey << 16) | (grey << 8) | (grey - 4);
    soft(
      g,
      spot.x +
        phase * phase * size * 0.35 +
        Math.sin(phase * 4 + spot.seed) * spot.height * 0.2,
      spot.y - spot.height * 0.8 - phase * size * 0.9,
      spot.height * 0.5 + phase * spot.height * 1.5,
      shade,
      0.5 * (1 - phase) * fadeIn,
      2,
    );
  }
}

/** Cracks in the armor, glowing near a fire when `add` is given. */
function cracks(
  g: Graphics,
  add: Graphics | undefined,
  x: number,
  y: number,
  size: number,
  seed: number,
): void {
  for (let crack = 0; crack < 3; crack++) {
    const s = seed * 31 + crack * 17;
    let cx = x + (hash(s) - 0.5) * size * 0.45,
      cy = y + (hash(s + 1) - 0.5) * size * 0.24,
      angle = hash(s + 2) * Math.PI * 2;
    g.fillStyle(0x15100c, 0.25);
    g.fillEllipse(cx, cy, size * 0.2, size * 0.11);
    const points = [{ x: cx, y: cy }];
    for (let segment = 0; segment < 4; segment++) {
      angle += (hash(s + 3 + segment) - 0.5) * 1.5;
      const length = size * (0.035 + hash(s + 9 + segment) * 0.045);
      cx += Math.cos(angle) * length;
      cy += Math.sin(angle) * length * 0.6;
      points.push({ x: cx, y: cy });
    }
    g.lineStyle(Math.max(1, size * 0.016), 0x0f0b08, 0.95);
    g.strokePoints(points as Phaser.Math.Vector2[]);
    if (!add) continue;
    // A faint ember glow along the first part of the crack.
    add.lineStyle(Math.max(1, size * 0.008), 0xff7a2a, 0.5);
    add.strokePoints(points.slice(0, 3) as Phaser.Math.Vector2[]);
  }
}

interface Layers {
  /** Cracks, breaches, flames and smoke. */
  fx: Graphics;
  /** Fire light with additive blending, for a burning entity only. */
  light?: Graphics;
}

/**
 * Battle damage for the entities of one scene. Each damaged entity gets its
 * own layers just above its sprite's depth, so a sprite in front of it (a
 * taller building lower on the screen) still hides its fire, while health
 * bars and markers on the overlay layer stay on top. Layers are created when
 * an entity becomes damaged and destroyed when it is repaired or removed.
 */
export class DamageEffects {
  private readonly layers = new Map<number, Layers>();
  private burning = new Set<number>();
  private drawing: DrawnDamage[] = [];

  constructor(private readonly scene: Phaser.Scene) {}

  /**
   * Call once per frame before the entities are drawn, with the camera's
   * view in simulation units when there is one.
   */
  begin(entities: readonly Burning[], view?: WorldRect): void {
    lastDrawn = this.drawing;
    this.drawing = [];
    this.burning = fullFires(entities, view);
    const damaged = new Set(entities.filter(showsDamage).map((e) => e.id));
    for (const [id, layers] of this.layers) {
      if (!damaged.has(id)) {
        this.drop(id);
        continue;
      }
      layers.fx.clear();
      if (layers.light && !this.burning.has(id)) {
        layers.light.destroy();
        delete layers.light;
      } else layers.light?.clear();
    }
  }

  /**
   * Draws a badly damaged entity scorched and cracked. Up to
   * `FULL_FIRE_LIMIT` of them (chosen in `begin`) also burn: fires break out
   * of breaches in the armor, light up the ground and the hull, throw embers
   * and send up soft smoke; larger entities burn in more places. Otherwise
   * it clears the tint (after a repair, for example). `time` is the tick
   * plus the frame's interpolation, so the fire moves smoothly between ticks.
   * With reduced motion the fire is still, without embers or smoke.
   */
  draw(
    sprite: Phaser.GameObjects.Image,
    entity: Entity,
    x: number,
    y: number,
    time: number,
  ): void {
    if (!showsDamage(entity)) {
      if (sprite.isTinted) sprite.clearTint();
      return;
    }
    const full = this.burning.has(entity.id),
      layers = this.layersOf(entity.id, full),
      g = layers.fx.setDepth(sprite.depth + 0.01),
      sheet = entitySheet(entity.kind),
      // The visible body: a large baked frame (the Headquarters) has wide
      // empty margins, so it is capped; vehicle frames match their body.
      size = Math.min(
        sheet?.displaySize ?? PRESENTATION[entity.kind].displaySize,
        140,
      ),
      // A baked vehicle stands on its position; a flat sprite is centered.
      centerY = sheet ? y - sheet.height * 0.45 : y,
      seed = entity.id * 7.31;
    this.drawing.push({
      id: entity.id,
      full,
      depth: g.depth,
      spriteDepth: sprite.depth,
    });
    if (!full) {
      sprite.setTint(SCORCHED);
      cracks(g, undefined, x, centerY, size, seed);
      return;
    }
    // Read only for a burning entity, and safe where there is no window.
    const reduced =
        typeof window !== "undefined" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches,
      add = layers.light!.setDepth(sprite.depth + 0.02),
      fires = size >= 110 ? 4 : size >= 60 ? 3 : 2,
      height = Math.min(26, Math.max(13, size * 0.22)),
      glow = reduced ? 0.5 : 0.5 + 0.5 * Math.sin(time * 1.3 + seed);
    // Scorched on top, lit warm from below by its own fire.
    const warm = (0x96 << 16) | (Math.round(0x74 + glow * 0x10) << 8) | 0x60;
    sprite.setTint(SCORCHED, SCORCHED, warm, warm);
    cracks(g, add, x, centerY, size, seed);
    const spots: Spot[] = Array.from({ length: fires }, (_, i) => ({
      x: x + (hash(seed + i * 3) - 0.5) * size * 0.5,
      y: centerY + (hash(seed + i * 3 + 1) - 0.5) * size * 0.2,
      height: height * (0.8 + hash(seed + i * 3 + 2) * 0.4),
      seed: seed + i * 11,
    }));
    for (const spot of spots) breach(g, spot);
    if (!reduced) smoke(g, spots[0]!, size, time);
    for (const spot of [...spots].sort((a, b) => a.y - b.y))
      fire(g, add, spot, time, reduced);
  }

  /** Destroys every layer (a new match or scene). */
  reset(): void {
    for (const id of [...this.layers.keys()]) this.drop(id);
    this.burning.clear();
    this.drawing = [];
    lastDrawn = [];
  }

  private layersOf(id: number, full: boolean): Layers {
    let layers = this.layers.get(id);
    if (!layers) {
      layers = { fx: this.scene.add.graphics() };
      this.layers.set(id, layers);
    }
    if (full && !layers.light)
      layers.light = this.scene.add.graphics().setBlendMode("ADD");
    return layers;
  }

  private drop(id: number): void {
    const layers = this.layers.get(id);
    layers?.fx.destroy();
    layers?.light?.destroy();
    this.layers.delete(id);
  }
}
