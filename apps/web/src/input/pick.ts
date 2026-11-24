import type { Entity, Point } from "@bac/shared";
import { altitudeOf, PRESENTATION } from "../art/presentation";
import { clickDistance } from "../art/units3d";
import { onBarrel } from "../rendering/buildings";

/**
 * The entity a click at `point` (simulation units) lands on, if any. The
 * nearest entity wins; standing figures are measured along their body. An
 * entity counts as hit inside its presentation hit radius, on its drawn
 * barrel, or where `onSprite` reports a visible pixel, so a click on a
 * building's tall upper body or its gun hits it, while a closer unit in front
 * of it still wins.
 */
export function pickAt(
  entities: readonly Entity[],
  point: Point,
  onSprite: (entity: Entity) => boolean = () => false,
): Entity | undefined {
  const reach = (e: Entity) => clickDistance(e, point);
  const byReach = [...entities]
    .filter((e) => !e.tunnel)
    .sort((a, b) => reach(a) - reach(b));
  // A flyer is drawn above everything on the ground, so a click on its body
  // picks it even when a ground unit is nearer or ties; its shadow is not part
  // of the body, so a click there still falls through to what is on the ground.
  const flyer = byReach.find(
    (e) => altitudeOf(e.kind) > 0 && reach(e) < PRESENTATION[e.kind].hitRadius,
  );
  if (flyer) return flyer;
  return byReach.find(
    (e) =>
      reach(e) < PRESENTATION[e.kind].hitRadius ||
      onBarrel(e, point) ||
      onSprite(e),
  );
}
