import { DEFINITIONS } from "@bac/content";
import type { EntityKind, Layer } from "@bac/shared";

/**
 * How one existing defense's reach is drawn during placement (#176): a ring
 * of `marks` arcs in `color`, each covering `drawn` of its share of the
 * circle, at `alpha` opacity and `width` pixels.
 */
export interface CoverageStyle {
  color: number;
  alpha: number;
  width: number;
  marks: number;
  drawn: number;
}

/** Blue dashes: a defense that also protects the ground. */
export const GROUND_COVERAGE: CoverageStyle = Object.freeze({
  color: 0x87c9ef,
  alpha: 0.68,
  width: 1.5,
  marks: 32,
  drawn: 0.6,
});

/**
 * Violet dots: a defense that only hits the air, such as the Iron Dome
 * (#490). Its red is kept close to its blue so it never reads as the blue
 * ground ring, and it differs from the green and red placement preview and
 * the gold supply crate rings.
 */
export const AIR_ONLY_COVERAGE: CoverageStyle = Object.freeze({
  color: 0xd99cf2,
  alpha: 0.85,
  width: 2,
  marks: 72,
  drawn: 0.3,
});

/**
 * The style for a weapon that can hit `targets` (undefined means both
 * layers). Violet is drawn only for a weapon that can hit the air and not
 * the ground, so it always promises anti-air protection and nothing else;
 * every other combination keeps the ground style.
 */
export function styleForTargets(
  targets: readonly Layer[] | undefined,
): CoverageStyle {
  return targets !== undefined &&
    targets.includes("air") &&
    !targets.includes("ground")
    ? AIR_ONLY_COVERAGE
    : GROUND_COVERAGE;
}

/**
 * The coverage style for a defense, chosen by what its weapon can hit,
 * never by its name, so a later air-only defense gets the same treatment.
 */
export function coverageStyle(kind: EntityKind): CoverageStyle {
  return styleForTargets(DEFINITIONS[kind].targets);
}
