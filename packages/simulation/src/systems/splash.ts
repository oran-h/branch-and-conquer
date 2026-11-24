import {
  TILE,
  type Entity,
  type GameState,
  type Point,
  type SplashProfile,
} from "@bac/shared";
import { DEFINITIONS, FOOTPRINT } from "@bac/content";
import { applyDamage, type DamageObserver } from "../entities";
import { isBuilding, tileOf } from "../buildings/occupancy";
import { shotDamage } from "../damage";
import { canTarget, layerOf } from "../targeting";
import { distance } from "../geometry";
import { effectiveAttackDamage } from "../topography";
import { protectedTunnel } from "../tunnels/protection";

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
 * The enemies a splash weapon hits around `target` (see `SplashProfile`):
 * living, on the target's layer, hittable by the weapon, not protected tunnel
 * entrances, and reached by the blast. The target is one of them only when
 * the profile includes it. A capped profile keeps the nearest, ties by id;
 * otherwise victims are in stable state order, so the result is deterministic.
 */
export function splashVictims(
  state: Readonly<GameState>,
  shooter: Entity,
  target: Entity,
  splash: SplashProfile,
): Entity[] {
  const layer = layerOf(target.kind);
  const centre = { x: target.x, y: target.y };
  const victims = state.entities.filter(
    (entity) =>
      (splash.primary === "included" || entity.id !== target.id) &&
      entity.owner !== shooter.owner &&
      entity.health > 0 &&
      layerOf(entity.kind) === layer &&
      canTarget(shooter, entity) &&
      // An enemy tunnel entrance stays protected until the whole connection
      // is built; the filter runs before the cap, so it takes no victim slot.
      !protectedTunnel(state, entity) &&
      (splash.reach === "body"
        ? blastReaches(entity, centre, splash.radius)
        : distance(entity, target) <= splash.radius),
  );
  if (splash.maxTargets === undefined) return victims;
  return victims
    .sort((a, b) => distance(a, target) - distance(b, target) || a.id - b.id)
    .slice(0, splash.maxTargets);
}

/**
 * Applies `shooter`'s splash around `target`: each victim takes the profile's
 * share of the damage a direct shot would deal it (`shotDamage`, then the
 * height between shooter and victim), and shields absorb first, as for any
 * hit. With the target excluded, each victim's hit also emits a `splash-hit`
 * event from the impact point, so the effect spreads outwards.
 */
export function splashShot(
  state: GameState,
  shooter: Entity,
  target: Entity,
  splash: SplashProfile,
  observer?: DamageObserver,
): void {
  for (const victim of splashVictims(state, shooter, target, splash)) {
    const direct = effectiveAttackDamage(
      state,
      shooter,
      victim,
      shotDamage(state, shooter, victim),
    );
    applyDamage(
      victim,
      splash.percent === 100
        ? direct
        : Math.max(1, Math.floor((direct * splash.percent + 50) / 100)),
      observer,
    );
    if (splash.primary === "excluded")
      state.events.push({
        tick: state.tick,
        type: "splash-hit",
        entityId: shooter.id,
        from: { x: target.x, y: target.y },
        to: { x: victim.x, y: victim.y },
        owner: shooter.owner,
      });
  }
}
