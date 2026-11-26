import type Phaser from "phaser";
import type { Entity } from "@bac/shared";
import { DEFINITIONS } from "@bac/content";
import { WORLD_TO_SCREEN } from "./metrics";

type Graphics = Phaser.GameObjects.Graphics;

/** Size of one munition pip and the gap after it, in screen pixels. */
export const PIP_SIZE = 2;
export const PIP_GAP = 1;

/**
 * Where each of a UAV's munition pips sits (#589): `load` pips in one row
 * centred on 0, as left edges in screen pixels, and whether each is still
 * loaded (the first `munitions` are; spent ones follow).
 */
export function munitionPips(
  munitions: number,
  load: number,
): { x: number; loaded: boolean }[] {
  const width = load * PIP_SIZE + (load - 1) * PIP_GAP;
  return Array.from({ length: load }, (_, i) => ({
    x: -width / 2 + i * (PIP_SIZE + PIP_GAP),
    loaded: i < munitions,
  }));
}

/**
 * The selected UAV's munitions as a row of pips under its health bar, at
 * `top`: bright while loaded, faint once spent, amber while it is flying
 * home or rearming.
 */
export function drawMunitionPips(
  g: Graphics,
  uav: Entity,
  x: number,
  top: number,
): void {
  const state = uav.uav;
  const load = DEFINITIONS[uav.kind].munitions?.load;
  if (!state || !load) return;
  const loaded = state.returning ? 0xe8b25a : 0xe9f2c8;
  const pips = munitionPips(state.munitions, load);
  const left = pips[0]!.x;
  const width = -2 * left;
  g.fillStyle(0x0a1715, 0.85);
  g.fillRect(x + left - 1, top - 1, width + 2, PIP_SIZE + 2);
  for (const pip of pips) {
    g.fillStyle(pip.loaded ? loaded : 0x3a4a44, pip.loaded ? 1 : 0.9);
    g.fillRect(x + pip.x, top, PIP_SIZE, PIP_SIZE);
  }
}

/** The loiter circle's radius in world units, matching the simulation's. */
export const LOITER_RADIUS = 3000;
/** How many dashes the drawn circle has. */
export const LOITER_DASHES = 24;

/**
 * The arcs of the dashed loiter circle as [start, end] angles in radians:
 * `dashes` dashes, each half of its share of the circle.
 */
export function loiterDashes(dashes = LOITER_DASHES): [number, number][] {
  const step = (Math.PI * 2) / dashes;
  return Array.from({ length: dashes }, (_, i) => [
    i * step,
    i * step + step / 2,
  ]);
}

/**
 * A selected UAV's watch area (#589): a dashed circle on the ground round
 * the point it circles, with a small mark at the centre. Nothing is drawn
 * before it has an area to circle.
 */
export function drawLoiterCircle(ground: Graphics, uav: Entity): void {
  const center = uav.uav?.loiter;
  if (!center) return;
  const x = center.x * WORLD_TO_SCREEN,
    y = center.y * WORLD_TO_SCREEN,
    radius = LOITER_RADIUS * WORLD_TO_SCREEN;
  ground.lineStyle(1.5, 0xbad787, 0.5);
  for (const [start, end] of loiterDashes()) {
    ground.beginPath();
    ground.arc(x, y, radius, start, end);
    ground.strokePath();
  }
  ground.lineStyle(1.5, 0xbad787, 0.7);
  ground.lineBetween(x - 4, y, x + 4, y);
  ground.lineBetween(x, y - 4, x, y + 4);
}
