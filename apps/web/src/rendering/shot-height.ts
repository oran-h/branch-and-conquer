import type { BattleEvent, Entity, EntityKind } from "@bac/shared";
import { altitudeOf } from "../art/presentation";

type Placed = Pick<Entity, "x" | "y" | "owner" | "kind">;

/**
 * Screen pixels an event's end point is lifted when it lands on a flyer, so a
 * tracer or blast meets the drawn body instead of its ground shadow.
 *
 * A destroyed event names the entity that died. A shot records the kind it hit
 * on the damage tick (`hit.targetKind`), which is exact even when a flyer
 * hovers at the same spot as a ground target. Older snapshots and shots the
 * fog of war has redacted carry no `hit`; for those it falls back to the
 * nearest enemy of the shooter, which can only misplace the end of a tracer,
 * never change an outcome. With no flyer alive there is nothing to lift.
 */
export function targetLiftOf(
  event: BattleEvent,
  kinds: ReadonlyMap<number, EntityKind>,
  entities: readonly Placed[],
  flyers: boolean,
): number {
  if (event.type === "destroyed") {
    const kind = kinds.get(event.entityId);
    return kind === undefined ? 0 : altitudeOf(kind);
  }
  if (event.type !== "shot") return 0;
  if (event.hit) return altitudeOf(event.hit.targetKind);
  if (!flyers) return 0;
  let nearest: EntityKind | undefined;
  let best = Infinity;
  for (const e of entities) {
    if (e.owner === event.owner) continue;
    const d = Math.hypot(e.x - event.to.x, e.y - event.to.y);
    if (d < best) {
      best = d;
      nearest = e.kind;
    }
  }
  return nearest === undefined ? 0 : altitudeOf(nearest);
}

/** Screen pixels a shot leaves from above its shooter's ground position. */
export function shooterLiftOf(
  event: BattleEvent,
  kinds: ReadonlyMap<number, EntityKind>,
): number {
  if (event.type !== "shot") return 0;
  const kind = event.hit?.shooterKind ?? kinds.get(event.entityId);
  return kind === undefined ? 0 : altitudeOf(kind);
}
