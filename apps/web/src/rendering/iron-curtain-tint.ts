import { TICKS_PER_SECOND, type Entity, type GameState } from "@bac/shared";
import { IRON_CURTAIN_TICKS } from "@bac/content";
import { ironCurtainCovers, ironCurtainTicksLeft } from "@bac/simulation";

// How a unit or building under an Iron Curtain is painted (#810). Kept apart
// from the cast and aiming drawing so the entity renderer needs no session.

/** A protected entity as drawn in the last frame, for browser tests. */
export interface DrawnIronCurtain {
  id: number;
  /** Fraction of its protection left, 1 when just cast. */
  left: number;
}

let drawn: DrawnIronCurtain[] = [];
let drawing: DrawnIronCurtain[] = [];

/** The entities drawn red under an Iron Curtain in the last frame. */
export function drawnIronCurtains(): readonly DrawnIronCurtain[] {
  return drawn;
}

/** Records an entity painted red this frame (called by the entity renderer). */
export function markIronCurtain(id: number, left: number): void {
  drawing.push({ id, left });
}

let aim: { tileX: number; tileY: number } | undefined;
let previewed: number[] = [];
let previewing: number[] = [];

/** The player's own entities drawn pink as "would be covered" last frame. */
export function drawnIronCurtainPreview(): readonly number[] {
  return previewed;
}

/**
 * Sets the tile the player is aiming the Iron Curtain at, or none. The
 * entity renderer previews it on the next frame.
 */
export function setIronCurtainPreview(
  tile: { tileX: number; tileY: number } | undefined,
): void {
  aim = tile;
}

/**
 * Whether the player's aim would cover `entity` (#810): one of their own,
 * alive and on the surface, within the circle, and not already protected.
 */
export function ironCurtainPreviewed(entity: Readonly<Entity>): boolean {
  return (
    aim !== undefined &&
    !entity.ironCurtain &&
    ironCurtainCovers({ owner: 0, ...aim }, entity)
  );
}

/** Records an entity drawn as previewed this frame (called by the entity renderer). */
export function markIronCurtainPreview(id: number): void {
  previewing.push(id);
}

/** Ends the frame: the entities painted in it become the drawn lists. */
export function publishIronCurtains(): void {
  drawn = drawing;
  drawing = [];
  previewed = previewing;
  previewing = [];
}

/**
 * Fraction of its protection `entity` has left, or 0 when it is not
 * protected now. The entity renderer paints it red while this is above 0.
 */
export function ironCurtainShare(
  state: Readonly<GameState>,
  entity: Readonly<Entity>,
): number {
  if (!entity.ironCurtain || entity.health <= 0) return 0;
  return ironCurtainTicksLeft(state, entity.owner) / IRON_CURTAIN_TICKS;
}

/** Ticks for one slow pulse of a protected unit's red. */
const PULSE_TICKS = 2 * TICKS_PER_SECOND;

/**
 * The red a protected unit or building is painted with (#810): an overlay
 * tint, so its own shading shows through. It pulses
 * slowly between a deep and a bright crimson; with reduced motion it stays
 * one steady red.
 */
export function ironCurtainTint(time: number, reduced: boolean): number {
  const wave = reduced
    ? 0.5
    : 0.5 + 0.5 * Math.sin((time / PULSE_TICKS) * Math.PI * 2);
  const red = 0xff;
  const other = Math.round(0x10 + 0x40 * wave);
  return (red << 16) | (other << 8) | other;
}

/**
 * The light, steady pink of a unit or building the aiming circle would
 * protect: clearly lighter than the real curtain's pulsing red.
 */
export const IRON_CURTAIN_PREVIEW_TINT = 0xffa0b4;
