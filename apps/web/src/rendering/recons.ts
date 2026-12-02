import type Phaser from "phaser";
import {
  TILE,
  type GameState,
  type Point,
  type ReconFlight,
} from "@bac/shared";
import {
  RECON_ENDURANCE_TICKS,
  RECON_SIGHT,
  RECON_SPEED,
  tileCenter,
} from "@bac/content";
import { reconOrigin, reconWaypoints } from "../input/recon";
import { RECON_SHEET, directionFrame } from "../art/units3d";
import { WORLD_TO_SCREEN as scale } from "./metrics";
import { pointerWorld } from "./pointer-world";

type Graphics = Phaser.GameObjects.Graphics;

/** Height a recon drone flies above its ground shadow, in pixels. */
const ALTITUDE = 22;
/** Team colours, bright enough to read on grass and over the clouds. */
const TEAM = { 0: 0xa9e2fa, 1: 0xffb39f } as const;
const OUT_OF_RANGE = 0xff6b5a;
const DARK = 0x14180f;

/** Distance a recon drone can fly before its endurance runs out. */
export const MAX_FLIGHT = RECON_SPEED * RECON_ENDURANCE_TICKS;

/** Distance a flying recon drone can still cover before its endurance ends. */
export function remainingFlight(
  recon: Pick<ReconFlight, "endTick">,
  tick: number,
): number {
  return RECON_SPEED * Math.max(0, recon.endTick - tick);
}

/**
 * The share of each leg of `points` within `budget` world units of flight:
 * 1 for a leg fully in range, 0 past the range, a fraction where it ends.
 */
export function legsInRange(
  points: readonly Point[],
  budget: number,
): number[] {
  const shares: number[] = [];
  let flown = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!,
      b = points[i]!;
    const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    shares.push(Math.max(0, Math.min(1, (budget - flown) / length)));
    flown += length;
  }
  return shares;
}

const screen = (p: Point) => ({ x: p.x * scale, y: p.y * scale });

/**
 * Line widths and markers are drawn in world pixels; when the camera zooms
 * out they grow by up to 3x, so the route stays readable at "Fit map".
 */
let k = 1;

/**
 * Draws a route as a line with a dark under-stroke, solid while within the
 * drone's flying range and dashed red past it, so the player sees where the
 * pass would end before launching.
 */
function drawRoute(
  g: Graphics,
  points: Point[],
  color: number,
  alpha = 1,
  budget = MAX_FLIGHT,
) {
  const shares = legsInRange(points, budget);
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!,
      b = points[i]!;
    const reach = shares[i - 1]!;
    const mid = { x: a.x + (b.x - a.x) * reach, y: a.y + (b.y - a.y) * reach };
    const [sa, sm, sb] = [screen(a), screen(mid), screen(b)];
    if (reach > 0) {
      g.lineStyle(4 * k, DARK, 0.7 * alpha);
      g.lineBetween(sa.x, sa.y, sm.x, sm.y);
      g.lineStyle(2 * k, color, alpha);
      g.lineBetween(sa.x, sa.y, sm.x, sm.y);
    }
    if (reach < 1) {
      // Dashes past the drone's range.
      const dx = sb.x - sm.x,
        dy = sb.y - sm.y,
        total = Math.hypot(dx, dy);
      g.lineStyle(2 * k, OUT_OF_RANGE, alpha);
      for (let d = 0; d < total; d += 10 * k) {
        const t0 = d / total,
          t1 = Math.min(1, (d + 5 * k) / total);
        g.lineBetween(
          sm.x + dx * t0,
          sm.y + dy * t0,
          sm.x + dx * t1,
          sm.y + dy * t1,
        );
      }
    }
  }
}

function drawWaypoint(g: Graphics, p: Point, color: number, index: number) {
  const s = screen(p);
  g.fillStyle(DARK, 0.75);
  g.fillCircle(s.x, s.y, 7 * k);
  g.lineStyle(2 * k, color, 1);
  g.strokeCircle(s.x, s.y, 7 * k);
  // One to four pips inside, so the order reads without text.
  g.fillStyle(color, 1);
  for (let i = 0; i <= index; i++)
    g.fillCircle(s.x + (i - index / 2) * 3 * k, s.y, 1.2 * k);
}

/** Where a recon drone is between ticks, and the way it is heading. */
function position(recon: ReconFlight, progress: number) {
  const waypoint = recon.route[Math.min(recon.leg, recon.route.length - 1)]!;
  const target = tileCenter(waypoint.tileX, waypoint.tileY);
  const dx = target.x - recon.x,
    dy = target.y - recon.y;
  const length = Math.hypot(dx, dy) || 1;
  const step = Math.min(length, RECON_SPEED * progress);
  return {
    x: recon.x + (dx / length) * step,
    y: recon.y + (dy / length) * step,
    heading: Math.atan2(dy, dx),
  };
}

/** The route preview while the player plans a recon pass. */
function drawPlan(g: Graphics): void {
  const origin = reconOrigin();
  if (!origin) return;
  const placed = reconWaypoints().map((w) => tileCenter(w.tileX, w.tileY));
  const camera = g.scene?.cameras?.main;
  const input = g.scene?.input;
  const hover =
    input && camera && input.isOver
      ? pointerWorld(camera, input.activePointer.x, input.activePointer.y)
      : undefined;
  const points: Point[] = [origin, ...placed];
  if (hover)
    points.push(
      tileCenter(Math.floor(hover.x / TILE), Math.floor(hover.y / TILE)),
    );
  drawRoute(g, points, TEAM[0]);
  placed.forEach((p, i) => drawWaypoint(g, p, TEAM[0], i));
}

/**
 * Recon drones (#370): the route preview while planning, then every recon
 * drone the player can see, with its remaining route. The drone itself is
 * the baked 3D quadcopter, facing its flight above a ground shadow; the
 * player's own drone also shows the ring of its live sight.
 */
export class ReconSprites {
  private readonly images = new Map<number, Phaser.GameObjects.Image>();
  constructor(private readonly scene: Phaser.Scene) {}

  render(g: Graphics, state: GameState, interpolation: number): void {
    const zoom = g.scene?.cameras?.main?.zoom ?? 1;
    k = Math.min(3, Math.max(1, 1 / zoom));
    drawPlan(g);
    const reduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    const flying = new Set<number>();
    for (const recon of state.recons) {
      flying.add(recon.id);
      const color = TEAM[recon.owner];
      const at = position(recon, interpolation);
      const rest = recon.route
        .slice(recon.leg)
        .map((w) => tileCenter(w.tileX, w.tileY));
      // Solid only as far as the drone can still fly before it runs out.
      drawRoute(
        g,
        [at, ...rest],
        color,
        0.7,
        remainingFlight(recon, state.tick + interpolation),
      );
      const x = at.x * scale,
        y = at.y * scale;
      if (recon.owner === 0) {
        g.lineStyle(1.5 * k, color, 0.55);
        g.strokeCircle(x, y, RECON_SIGHT * scale);
        g.fillStyle(color, 0.06);
        g.fillCircle(x, y, RECON_SIGHT * scale);
      }
      g.fillStyle(DARK, 0.3);
      g.fillEllipse(x + 3, y + 2, 30, 11);
      // A small hover bob, so it reads as airborne; still under reduced motion.
      const bob = reduced
        ? 0
        : Math.sin((state.tick + interpolation) * 0.3 + recon.id) * 2;
      let image = this.images.get(recon.id);
      if (!image) {
        image = this.scene.add
          .image(x, y, RECON_SHEET.texture(recon.owner), 0)
          .setOrigin(RECON_SHEET.origin.x, RECON_SHEET.origin.y)
          .setDepth(10001);
        this.images.set(recon.id, image);
      }
      const size = RECON_SHEET.displaySize * Math.min(1.8, k);
      image
        .setDisplaySize(size, size)
        .setPosition(x, y - ALTITUDE + bob)
        .setFrame(directionFrame(at.heading));
    }
    for (const [id, image] of this.images)
      if (!flying.has(id)) {
        image.destroy();
        this.images.delete(id);
      }
  }

  reset(): void {
    for (const image of this.images.values()) image.destroy();
    this.images.clear();
  }
}
