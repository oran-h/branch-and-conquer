import type Phaser from "phaser";
import type { Entity, GameState, Point } from "@bac/shared";
import { DEFINITIONS } from "@bac/content";
import { entityElevation, maxEffectiveRange } from "@bac/simulation";
import { WORLD_TO_SCREEN as scale } from "./metrics";

/**
 * Attack range rings for the player's selection (issue #181). Presentation
 * only: radii come from the same definitions the simulation uses, and nothing
 * here affects the match.
 */

/** One ring to draw, in simulation units. */
export interface RangeRing {
  range: number;
  x: number;
  y: number;
}

export interface RangeRingOptions {
  /** True when the preference is off or while aiming/placing. */
  hidden: boolean;
  /** Where each entity is drawn this frame; defaults to its tick position. */
  position?: (entity: Entity) => Point;
}

/** One decision shared by the selection and hovered-enemy rings. */
export function rangeRingsHidden(
  showAttackRangeRings: boolean,
  modeHidesRings: boolean,
): boolean {
  return !showAttackRangeRings || modeHidesRings;
}

/**
 * Radius of the selected unit's existing high-ground circle (#181). The
 * circle is drawn by EntityRenderer, not by the flat-ground debug hook, so
 * share the visibility guard and keep its boosted simulation range.
 */
export function highGroundRangeRadius(
  state: GameState,
  entity: Entity,
  showAttackRangeRings: boolean,
): number | null {
  const baseRange = DEFINITIONS[entity.kind].weapon?.range ?? 0;
  if (
    baseRange <= 0 ||
    entityElevation(state, entity) <= 0 ||
    rangeRingsHidden(showAttackRangeRings, false)
  )
    return null;
  return maxEffectiveRange(state, entity, baseRange);
}

/**
 * One faint ring around each of the player's selected, living entities that
 * has a range, smallest first. Each ring is centered on its own entity, so a
 * ring never suggests reach that no selected unit has (a shared ring at the
 * group's center would, once units spread out). Rings that would be drawn
 * exactly on top of each other (same range, same rounded position) are drawn
 * once. Entities without a range (Harvesters, headquarters) and underground
 * units add none: a surface circle would misrepresent underground reach.
 * Artillery reaches across most of the map, so its ring appears only when
 * every selected entity is Artillery.
 */
export function rangeRings(
  selected: readonly Entity[],
  options: RangeRingOptions,
): RangeRing[] {
  if (options.hidden) return [];
  const own = selected.filter((e) => e.owner === 0 && e.health > 0);
  const onlyArtillery =
    own.length > 0 && own.every((e) => e.kind === "artillery");
  const rings = new Map<string, RangeRing>();
  for (const entity of own) {
    if (entity.tunnel) continue;
    const range = DEFINITIONS[entity.kind].weapon?.range;
    if (range === undefined) continue;
    if (entity.kind === "artillery" && !onlyArtillery) continue;
    const at = options.position?.(entity) ?? { x: entity.x, y: entity.y };
    const ring = { range, x: Math.round(at.x), y: Math.round(at.y) };
    rings.set(`${ring.range}:${ring.x}:${ring.y}`, ring);
  }
  return [...rings.values()].sort(
    (a, b) => a.range - b.range || a.x - b.x || a.y - b.y,
  );
}

/** The rings drawn on the last frame, for development checks and tests. */
let drawn: readonly RangeRing[] = [];
export const drawnRangeRings = (): readonly RangeRing[] => drawn;

/** Faint rings in the selection color, like the placement range preview. */
export function drawRangeRings(
  g: Phaser.GameObjects.Graphics,
  rings: readonly RangeRing[],
): void {
  drawn = rings;
  for (const ring of rings) {
    // Low alpha: where several rings overlap the line stays readable.
    g.lineStyle(1.5, 0xbad787, 0.45);
    g.strokeCircle(ring.x * scale, ring.y * scale, ring.range * scale);
  }
}

/**
 * A hovered enemy has its own warning ring. Only observed enemies reach this
 * function: callers must use the fog-filtered observation, never the full
 * simulation state.
 */
export function enemyHoverRangeRing(
  enemy: Entity | undefined,
  options: RangeRingOptions,
): RangeRing | null {
  if (options.hidden || !enemy || enemy.owner !== 1 || enemy.health <= 0)
    return null;
  const range = DEFINITIONS[enemy.kind].weapon?.range;
  if (!range) return null;
  const at = options.position?.(enemy) ?? enemy;
  return { range, x: Math.round(at.x), y: Math.round(at.y) };
}

/** Last-frame enemy ring, for native tests. */
let drawnEnemy: RangeRing | null = null;
export const drawnEnemyHoverRing = (): RangeRing | null => drawnEnemy;

/** Distinct, unobtrusive warning color; never modifies targeting or range. */
export function drawEnemyHoverRing(
  g: Phaser.GameObjects.Graphics,
  ring: RangeRing | null,
): void {
  drawnEnemy = ring;
  if (!ring) return;
  g.lineStyle(1.5, 0xe98c80, 0.55);
  g.strokeCircle(ring.x * scale, ring.y * scale, ring.range * scale);
}
