import { TILE, type Entity, type GameState, type Point } from "@bac/shared";
import { DEFINITIONS, FOOTPRINT } from "@bac/content";
import { applyDamage, type DamageObserver } from "../entities";
import { isBuilding, tileOf } from "../buildings/occupancy";
import { shotDamage } from "../damage";
import { canTarget } from "../targeting";
import { effectiveAttackDamage } from "../topography";
import { protectedTunnel } from "../tunnels/protection";
import { damageGarrison, garrisonShotDamage } from "../garrisons/damage";
import { garrisonDistance } from "../garrisons/state";

/**
 * Whether a blast of `radius` around `center` reaches an entity: a unit when
 * the blast touches its body, a building when it touches any part of its
 * footprint. Integer arithmetic keeps the result exact and deterministic.
 */
export function blastReaches(
  entity: Entity,
  center: Point,
  radius: number,
): boolean {
  if (isBuilding(entity)) {
    const { tileX, tileY } = tileOf(entity);
    const half = FOOTPRINT[entity.kind];
    const left = (tileX - half) * TILE,
      right = (tileX + half + 1) * TILE,
      top = (tileY - half) * TILE,
      bottom = (tileY + half + 1) * TILE;
    const dx = center.x - Math.max(left, Math.min(center.x, right)),
      dy = center.y - Math.max(top, Math.min(center.y, bottom));
    return dx * dx + dy * dy <= radius * radius;
  }
  const reach = radius + DEFINITIONS[entity.kind].radius;
  const dx = entity.x - center.x,
    dy = entity.y - center.y;
  return dx * dx + dy * dy <= reach * reach;
}

/**
 * Bursts a shot from `shooter` at `center`: every living enemy unit and
 * building the blast reaches takes the shooter's shot damage once, scaled for
 * its own armor and including research, exactly as if it were the target
 * (`shotDamage`), adjusted for the height between the shooter and that
 * entity (`effectiveAttackDamage`); shields absorb first, as for any hit. The shooter's own
 * side is never damaged, and neither is anything its weapon cannot target
 * (`canTarget`): a ground-only grenade passes under aircraft and drones.
 * Entities are visited in stable state order, so the result is deterministic.
 */
export function explode(
  state: GameState,
  shooter: Entity,
  center: Point,
  radius: number,
  observer?: DamageObserver,
): void {
  if (
    !shooter.tunnel &&
    (DEFINITIONS[shooter.kind].targets ?? ["ground", "air"]).includes("ground")
  )
    for (const building of state.garrisons ?? [])
      if (
        building.owner !== shooter.owner &&
        building.health > 0 &&
        garrisonDistance(building, center) <= radius
      )
        damageGarrison(
          state,
          building,
          garrisonShotDamage(state, shooter, building),
        );
  for (const entity of state.entities)
    if (
      entity.owner !== shooter.owner &&
      entity.health > 0 &&
      !protectedTunnel(state, entity) &&
      canTarget(shooter, entity) &&
      blastReaches(entity, center, radius)
    )
      applyDamage(
        entity,
        effectiveAttackDamage(
          state,
          shooter,
          entity,
          shotDamage(state, shooter, entity),
        ),
        observer,
      );
}
