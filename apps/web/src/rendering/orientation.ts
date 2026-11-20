import type Phaser from "phaser";
import type { EntityKind } from "@bac/shared";
import { PRESENTATION } from "../art/presentation";

/**
 * How far from due north or south (as |cos(facing)|) a side view keeps the
 * side it already shows: about ±11.5°, so a unit driving straight up or down
 * does not flip back and forth as its path wiggles.
 */
export const SIDE_VIEW_DEAD_ZONE = 0.2;

/**
 * Whether a side-view sprite should be mirrored to face west. Inside the
 * dead zone around north and south it keeps its previous side.
 */
export function facesWest(facing: number, previous: boolean): boolean {
  const east = Math.cos(facing);
  if (Math.abs(east) < SIDE_VIEW_DEAD_ZONE) return previous;
  return east < 0;
}

/**
 * Turns a flat (unsheeted) unit sprite toward its facing. Top-down artwork
 * rotates; side-view artwork stays upright and is mirrored to face west,
 * because rotating it would turn it upside down. Presentation only.
 */
export function orient(
  sprite: Phaser.GameObjects.Image,
  kind: EntityKind,
  facing: number,
): void {
  if (PRESENTATION[kind].sideView)
    sprite.setRotation(0).setFlipX(facesWest(facing, sprite.flipX));
  else sprite.setRotation(facing);
}
