import type { Entity, Point } from "@bac/shared";

/**
 * Turns a directionally armored target's chassis (#633) so that `from` is
 * square on its side, where a direct shot takes its ordinary damage. Tests of
 * other rules (shields, hit feedback, spotting, rockets) use it so their
 * exact numbers do not depend on which way the Tank happens to face. Units
 * without directional armor are left alone.
 */
export function broadside(target: Entity, from: Point): void {
  if (target.hullFacing === undefined) return;
  target.hullFacing =
    Math.atan2(from.y - target.y, from.x - target.x) + Math.PI / 2;
}
