import type Phaser from "phaser";
import type { GameState, PlayerId } from "@bac/shared";
import { aircraftColumn, airstrikeDrops, missileReleased } from "@bac/content";
import { airstrikeAim, targetingScatteredAirstrike } from "../input/airstrike";
import type { AimedTile } from "../input/airstrike-footprint";
import { TILE_PIXELS } from "./metrics";
import { pointerWorld } from "./pointer-world";

type Graphics = Phaser.GameObjects.Graphics;

let drawnAim: readonly AimedTile[] = [];

/** The tiles the aiming preview outlined in the last rendered frame. */
export function drawnAirstrikeAim(): readonly AimedTile[] {
  return drawnAim;
}

/** Spacing of the diagonal hatch inside an aimed tile, in pixels. */
const HATCH_SPACING = 8;

/**
 * One aimed tile: a faint diagonal hatch (a pattern, so the footprint does not
 * rely on colour alone and units underneath stay visible) inside a thin amber
 * outline over a dark under-stroke, which keeps the edge readable on green
 * ground, pale crystals and team colours alike. Static, so reduced motion
 * needs no other version.
 */
function drawAimedTile(g: Graphics, x: number, y: number): void {
  const size = TILE_PIXELS - 4,
    left = x + 2,
    top = y + 2;
  g.lineStyle(1, 0xffd08a, 0.45);
  for (let k = HATCH_SPACING; k < 2 * size; k += HATCH_SPACING)
    g.lineBetween(
      left + Math.min(k, size),
      top + Math.max(0, k - size),
      left + Math.max(0, k - size),
      top + Math.min(k, size),
    );
  g.lineStyle(3, 0x14180f, 0.8);
  g.strokeRect(left, top, size, size);
  g.lineStyle(1.5, 0xffb754, 1);
  g.strokeRect(left, top, size, size);
}

/**
 * Outlines the tiles the airstrike being aimed would hit. The pointer is
 * converted again every frame in the view this frame draws (`pointerWorld`), so
 * the outline stays under the cursor while the camera pans or zooms, and it
 * leaves the map when the pointer leaves the battlefield. Only the local player
 * sees it.
 */
function drawAim(g: Graphics): void {
  const input = g.scene?.input;
  const camera = g.scene?.cameras?.main;
  const world =
    input && camera && input.isOver
      ? pointerWorld(camera, input.activePointer.x, input.activePointer.y)
      : undefined;
  const drawn: AimedTile[] = [];
  for (const tile of airstrikeAim(world)) {
    drawAimedTile(g, tile.tileX * TILE_PIXELS, tile.tileY * TILE_PIXELS);
    if (targetingScatteredAirstrike()) {
      const x = tile.tileX * TILE_PIXELS + 6;
      const y = tile.tileY * TILE_PIXELS + 6;
      const digits = [
        [
          [4, 0],
          [4, 10],
        ],
        [
          [0, 0],
          [7, 0],
          [7, 5],
          [0, 5],
          [0, 10],
          [7, 10],
        ],
        [
          [0, 0],
          [7, 0],
          [7, 10],
          [0, 10],
        ],
      ];
      const points = digits[drawn.length]!;
      g.fillStyle(0x14180f, 0.95).fillRect(x - 2, y - 2, 12, 14);
      g.lineStyle(2, 0xffd08a);
      for (let i = 1; i < points.length; i++) {
        const [ax = 0, ay = 0] = points[i - 1]!;
        const [bx = 0, by = 0] = points[i]!;
        g.lineBetween(x + ax, y + ay, x + bx, y + by);
      }
      if (drawn.length === 2) g.lineBetween(x, y + 5, x + 7, y + 5);
    }
    drawn.push(tile);
  }
  drawnAim = drawn;
}

function drawAircraft(
  g: Graphics,
  x: number,
  y: number,
  owner: PlayerId,
): void {
  const team = owner === 0 ? 0x69accc : 0xd67a63;
  g.save()
    .translateCanvas(x, y)
    .scaleCanvas(owner === 0 ? 1 : -1, 1);
  // Swept wings and tailplane sit behind the long, light-edged fuselage.
  g.fillStyle(0x243538);
  g.fillTriangle(10, 0, -14, -24, -7, 0);
  g.fillTriangle(10, 0, -14, 24, -7, 0);
  g.fillStyle(team);
  g.fillTriangle(8, -2, -13, -22, -7, -6);
  g.fillTriangle(8, 2, -13, 22, -7, 6);
  g.fillTriangle(-14, 0, -25, -11, -22, 0);
  g.fillTriangle(-14, 0, -25, 11, -22, 0);
  g.fillStyle(0x34494d);
  g.fillEllipse(1, 0, 51, 12);
  g.fillStyle(0xc6d4c7);
  g.fillEllipse(2, -1, 47, 8);
  g.fillStyle(team);
  g.fillRect(-18, -4, 6, 7);
  g.fillStyle(0x263e49);
  g.fillEllipse(11, -1, 13, 6);
  g.fillStyle(0xc7edf4);
  g.fillEllipse(12, -2, 6, 2);
  g.restore();
}

/** Screen y of an airstrike's plane flying over the ground row at `groundY`. */
export function strikePlaneY(groundY: number): number {
  const fallDirection = groundY < 2 * TILE_PIXELS ? -1 : 1;
  return groundY - fallDirection * 56;
}

export function drawAirstrikes(
  g: Graphics,
  state: GameState,
  interpolation: number,
): void {
  drawAim(g);
  drawFlights(g, state, interpolation);
}

/**
 * The planes and the missiles in the air. A plane an Iron Dome shot down
 * disappears at once, while the missiles it had already released keep falling
 * and land; one it never released is never drawn.
 */
export function drawFlights(
  g: Graphics,
  state: GameState,
  interpolation: number,
): void {
  for (const flight of state.airstrikes) {
    const age = state.tick - flight.startTick - 1 + interpolation;
    const groundY = (flight.tileY + 0.5) * TILE_PIXELS;

    const planeY = strikePlaneY(groundY);
    const planeX =
      aircraftColumn(flight.owner, state.map.width, age) * TILE_PIXELS;
    for (const drop of airstrikeDrops(flight, state.map.width)) {
      if (
        flight.targets &&
        age >= 0 &&
        age < drop.impactAge &&
        missileReleased(flight, drop)
      )
        drawAimedTile(g, drop.tileX * TILE_PIXELS, drop.tileY * TILE_PIXELS);
      if (
        !missileReleased(flight, drop) ||
        age < drop.releaseAge ||
        age >= drop.impactAge
      )
        continue;
      const progress =
        (age - drop.releaseAge) / (drop.impactAge - drop.releaseAge);
      const x = (drop.tileX + 0.5) * TILE_PIXELS;
      const targetY = (drop.tileY + 0.5) * TILE_PIXELS;
      const fallDirection = targetY < planeY ? -1 : 1;
      const y = planeY + (targetY - planeY) * progress * progress;
      g.fillStyle(0xffb754, 0.9);
      g.fillTriangle(
        x - 2,
        y - 3 * fallDirection,
        x + 2,
        y - 3 * fallDirection,
        x,
        y - 12 * fallDirection,
      );
      g.fillStyle(0x283b40);
      g.fillEllipse(x, y, 7, 14);
      g.fillStyle(0xe2ddbb);
      g.fillEllipse(x, y + fallDirection, 4, 9);
    }
    // This age runs one tick behind the simulation's, so the plane shot down at
    // `downedAge` is hidden from the first frame that has it.
    if (flight.downedAge === undefined || age < flight.downedAge - 1)
      drawAircraft(g, planeX, planeY, flight.owner);
  }
}
