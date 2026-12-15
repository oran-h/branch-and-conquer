import type Phaser from "phaser";
import type { GameState, Point } from "@bac/shared";
import { DEFINITIONS } from "@bac/content";
import { WORLD_TO_SCREEN } from "./metrics";

/** A chassis-front marker drawn in the last frame, for browser tests (#633). */
export interface DrawnHull {
  id: number;
  /** The chassis heading the marker points along, in radians. */
  heading: number;
}

let lastDrawn: DrawnHull[] = [];

/** The units drawn with a chassis-front marker in the last rendered frame. */
export function drawnHulls(): readonly DrawnHull[] {
  return lastDrawn;
}

/**
 * Directional armor (#633): a chevron at the front edge of each such unit's
 * ring, pointing along its chassis heading, so the protected front reads by
 * shape and position, not colour alone. The sprite keeps showing its aim.
 */
export function drawHullMarkers(
  state: Readonly<GameState>,
  previous: ReadonlyMap<number, Point>,
  blend: number,
  g: Phaser.GameObjects.Graphics,
  pixel: number,
): void {
  const drawn: DrawnHull[] = [];
  for (const entity of state.entities) {
    if (entity.hullFacing === undefined || entity.health <= 0 || entity.tunnel)
      continue;
    const start = previous.get(entity.id) ?? entity;
    const x = (start.x + (entity.x - start.x) * blend) * WORLD_TO_SCREEN;
    const y = (start.y + (entity.y - start.y) * blend) * WORLD_TO_SCREEN;
    // Clear of the sprite, which is wider than the unit's footprint.
    const reach = DEFINITIONS[entity.kind].radius * WORLD_TO_SCREEN + 8;
    const heading = entity.hullFacing;
    const ahead = { x: Math.cos(heading), y: Math.sin(heading) };
    const side = { x: -ahead.y, y: ahead.x };
    const tip = {
      x: x + ahead.x * (reach + 11),
      y: y + ahead.y * (reach + 11),
    };
    const base = { x: x + ahead.x * reach, y: y + ahead.y * reach };
    const left = { x: base.x + side.x * 8, y: base.y + side.y * 8 };
    const right = { x: base.x - side.x * 8, y: base.y - side.y * 8 };
    g.fillStyle(0xf2f4ee, 0.95);
    g.fillTriangle(tip.x, tip.y, left.x, left.y, right.x, right.y);
    g.lineStyle(1.5 * pixel, 0x14180f, 0.9);
    g.strokeTriangle(tip.x, tip.y, left.x, left.y, right.x, right.y);
    drawn.push({ id: entity.id, heading });
  }
  lastDrawn = drawn;
}
