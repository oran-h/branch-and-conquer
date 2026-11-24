import type Phaser from "phaser";
import { TILE, type DroneFlight, type GameState } from "@bac/shared";
import { DRONE_BLAST_TILES, DRONE_SPEED, tileCenter } from "@bac/content";
import { droneAim } from "../input/drone";
import { DRONE_SHEET, directionFrame } from "../art/units3d";
import { TILE_PIXELS, WORLD_TO_SCREEN as scale } from "./metrics";
import { pointerWorld } from "./pointer-world";

type Graphics = Phaser.GameObjects.Graphics;

/** Height a drone flies above its ground shadow, in pixels. */
const ALTITUDE = 26;
/** Brighter team colours for the inbound marker, readable on grass. */
const MARK = { 0: 0xa9e2fa, 1: 0xffb39f } as const;

/**
 * A hatched area with a dark under-stroke and a coloured outline: readable
 * on any ground without relying on colour alone. `alpha` scales it for the
 * pulse while a drone is inbound.
 */
function drawArea(
  g: Graphics,
  tileX: number,
  tileY: number,
  color: number,
  alpha: number,
): void {
  const reach = DRONE_BLAST_TILES;
  const left = (tileX - reach) * TILE_PIXELS + 2,
    top = (tileY - reach) * TILE_PIXELS + 2,
    size = (2 * reach + 1) * TILE_PIXELS - 4;
  g.lineStyle(1.2, color, 0.55 * alpha);
  for (let k = 10; k < 2 * size; k += 10)
    g.lineBetween(
      left + Math.min(k, size),
      top + Math.max(0, k - size),
      left + Math.max(0, k - size),
      top + Math.min(k, size),
    );
  g.lineStyle(4, 0x14180f, 0.85 * alpha);
  g.strokeRect(left, top, size, size);
  g.lineStyle(2, color, alpha);
  g.strokeRect(left, top, size, size);
  // The target tile itself, where the damage is heaviest.
  const center = tileCenter(tileX, tileY);
  g.lineStyle(1.5, color, alpha);
  g.strokeCircle(center.x * scale, center.y * scale, TILE_PIXELS * 0.32);
}

/** While aiming: the 3 x 3 blast under the cursor. Only the aimer sees it. */
function drawAim(g: Graphics): void {
  const input = g.scene?.input;
  const camera = g.scene?.cameras?.main;
  const world =
    input && camera && input.isOver
      ? pointerWorld(camera, input.activePointer.x, input.activePointer.y)
      : undefined;
  if (!world || !droneAim(world).length) return;
  drawArea(
    g,
    Math.floor(world.x / TILE),
    Math.floor(world.y / TILE),
    0xffb754,
    1,
  );
}

/** Where a drone is between ticks: forward along its line by `progress`. */
function position(drone: DroneFlight, progress: number) {
  const target = tileCenter(drone.tileX, drone.tileY);
  const dx = target.x - drone.x,
    dy = target.y - drone.y;
  const length = Math.hypot(dx, dy) || 1;
  const step = Math.min(length, DRONE_SPEED * progress);
  return {
    x: drone.x + (dx / length) * step,
    y: drone.y + (dy / length) * step,
    heading: Math.atan2(dy, dx),
  };
}

/**
 * Strike drones: the aiming preview, then every drone in flight with a
 * marker on its target that both sides see, so a defender can scatter. The
 * drone itself is the baked 3D sprite, facing its flight, above a shadow on
 * the ground.
 */
export class DroneSprites {
  private readonly images = new Map<number, Phaser.GameObjects.Image>();
  constructor(private readonly scene: Phaser.Scene) {}

  render(g: Graphics, state: GameState, interpolation: number): void {
    drawAim(g);
    const reduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    const flying = new Set<number>();
    for (const drone of state.drones) {
      flying.add(drone.id);
      const pulse = reduced
        ? 1
        : 0.8 + 0.2 * Math.sin((state.tick + interpolation) * 0.5);
      drawArea(g, drone.tileX, drone.tileY, MARK[drone.owner], pulse);
      const at = position(drone, interpolation);
      const x = at.x * scale,
        y = at.y * scale;
      g.fillStyle(0x000000, 0.28);
      g.fillEllipse(x + 4, y + 2, 34, 12);
      // A gentle bob, so a drone reads as flying; still under reduced motion.
      const bob = reduced
        ? 0
        : Math.sin((state.tick + interpolation) * 0.35 + drone.id) * 2;
      let image = this.images.get(drone.id);
      if (!image) {
        image = this.scene.add
          .image(x, y, DRONE_SHEET.texture(drone.owner), 0)
          .setOrigin(DRONE_SHEET.origin.x, DRONE_SHEET.origin.y)
          .setDisplaySize(DRONE_SHEET.displaySize, DRONE_SHEET.displaySize)
          .setDepth(10001);
        this.images.set(drone.id, image);
      }
      image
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
