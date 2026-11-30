import { DEFINITIONS, isInfantry } from "@bac/content";
import type { Entity, GameState, Point } from "@bac/shared";
import { applyDamage, type DamageObserver } from "../entities";
import { event } from "../events";
import { walkable } from "../pathfinding";
import { tileOf } from "../buildings/occupancy";
import { canTraverseElevation } from "../topography";
import { isEntrenched } from "./trenches";

/** One rule for both movement permission and the post-movement contact test. */
export function canCrush(
  state: GameState,
  tank: Entity,
  unit: Entity,
): boolean {
  return (
    tank.kind === "tank" &&
    tank.health > 0 &&
    !tank.tunnel &&
    tank.owner !== unit.owner &&
    unit.health > 0 &&
    !unit.tunnel &&
    isInfantry(unit.kind) &&
    !isEntrenched(state, unit)
  );
}

/** Tick-local only: never retained in GameState, a snapshot or a replay. */
export function crushPositions(state: GameState): Map<number, Point> {
  return new Map(
    state.entities
      .filter(
        (e) =>
          (e.kind === "tank" || isInfantry(e.kind)) &&
          e.health > 0 &&
          !e.tunnel,
      )
      .map((e) => [e.id, { x: e.x, y: e.y }]),
  );
}

/** Body radii do not reach through a cliff, wall or blocked diagonal corner.
 * Contacting bodies can span at most one tile in either axis. */
function groundContact(state: GameState, tank: Entity, unit: Entity): boolean {
  const { tileX: x, tileY: y } = tileOf(tank);
  const { tileX: tx, tileY: ty } = tileOf(unit);
  if (
    !walkable(state, x, y, tank) ||
    !walkable(state, tx, ty, unit) ||
    !canTraverseElevation(state, x, y, tx, ty)
  )
    return false;
  if (x === tx || y === ty) return true;
  return (
    walkable(state, x, ty, unit) &&
    walkable(state, tx, y, unit) &&
    canTraverseElevation(state, x, y, x, ty) &&
    canTraverseElevation(state, x, ty, tx, ty) &&
    canTraverseElevation(state, x, y, tx, y) &&
    canTraverseElevation(state, tx, y, tx, ty)
  );
}

/** Resolve swept body contact after all unit movement, using both units' paths
 * in the same tick. Infantry that move aside before contact survive. Sorting
 * makes attribution/event order stable, and the
 * health guard ensures that multiple Tanks cannot kill/count a victim twice.
 * A Tank killed before this phase cannot crush, even if it moved earlier.
 */
export function resolveCrushing(
  state: GameState,
  before: ReadonlyMap<number, Point>,
  observer?: DamageObserver,
): void {
  const tanks = state.entities
    .filter((e) => {
      const start = before.get(e.id);
      return (
        start &&
        e.kind === "tank" &&
        e.health > 0 &&
        !e.tunnel &&
        (start.x !== e.x || start.y !== e.y)
      );
    })
    .sort((a, b) => a.id - b.id);
  if (!tanks.length) return;
  const infantry = state.entities
    .filter((e) => isInfantry(e.kind))
    .sort((a, b) => a.id - b.id);
  for (const tank of tanks)
    for (const unit of infantry) {
      if (!canCrush(state, tank, unit)) continue;
      const start = before.get(tank.id)!;
      const infantryStart = before.get(unit.id);
      // Units leaving containment this tick have no surface trajectory, and
      // a Tank cannot crush infantry under an Iron Curtain (#810).
      if (!infantryStart || unit.ironCurtain) continue;
      const radius = DEFINITIONS.tank.radius + DEFINITIONS[unit.kind].radius;
      const dx = start.x - infantryStart.x;
      const dy = start.y - infantryStart.y;
      const vx = tank.x - start.x - (unit.x - infantryStart.x);
      const vy = tank.y - start.y - (unit.y - infantryStart.y);
      const speedSquared = vx * vx + vy * vy;
      const time =
        speedSquared === 0
          ? 0
          : Math.max(0, Math.min(1, -(dx * vx + dy * vy) / speedSquared));
      if ((dx + time * vx) ** 2 + (dy + time * vy) ** 2 >= radius ** 2)
        continue;
      const tankContact = {
        ...tank,
        x: start.x + time * (tank.x - start.x),
        y: start.y + time * (tank.y - start.y),
      };
      const unitContact = {
        ...unit,
        x: infantryStart.x + time * (unit.x - infantryStart.x),
        y: infantryStart.y + time * (unit.y - infantryStart.y),
      };
      if (
        !canCrush(state, tankContact, unitContact) ||
        !groundContact(state, tankContact, unitContact)
      )
        continue;
      applyDamage(unit, unit.health + unit.shield, observer);
      // Victim-owned and position-only: no hidden Tank identity is disclosed.
      event(state, "crushed", unit, {
        x: Math.round(unitContact.x),
        y: Math.round(unitContact.y),
      });
    }
}
