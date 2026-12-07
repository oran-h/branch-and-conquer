import type { Entity, GameState } from "@bac/shared";
import { DEFINITIONS, HEALERS } from "@bac/content";
import { isUnit } from "../buildings/occupancy";
import { battleDistance } from "../layers";
import { event } from "../events";
import { weaponCooldown } from "./combat-stim";

/**
 * Restores health to the most wounded friendly units around a healer, up to
 * its profile's target limit, and returns how many were healed. Units healed
 * recently are skipped, so healer pulses never stack. A healer heals itself
 * only beside another wounded friendly unit: a full-health companion (or
 * none) is not enough, so a healer cannot sustain itself in a duel.
 */
function heal(state: GameState, healer: Entity): number {
  const profile = HEALERS[healer.kind];
  if (!profile) return 0;
  const nearby = state.entities.filter(
    (e) =>
      e.owner === healer.owner &&
      e.health > 0 &&
      isUnit(e) &&
      battleDistance(e, healer) <= profile.radius,
  );
  if (!nearby.some((e) => e.id !== healer.id && e.health < e.maxHealth))
    return 0;
  const healed = nearby
    .filter((e) => e.health < e.maxHealth && e.nextHealTick <= state.tick)
    .sort(
      (a, b) =>
        b.maxHealth - b.health - (a.maxHealth - a.health) || a.id - b.id,
    )
    .slice(0, profile.maxTargets);
  for (const unit of healed) {
    unit.health = Math.min(unit.maxHealth, unit.health + profile.amount);
    unit.nextHealTick = state.tick + profile.lockoutTicks;
    event(state, "heal", healer, unit, undefined, unit.id);
  }
  return healed.length;
}

/** Called after a unit fires: every healer shot releases a visible pulse. */
export function releaseHealPulse(state: GameState, healer: Entity): void {
  if (!HEALERS[healer.kind]) return;
  heal(state, healer);
  event(state, "heal-pulse", healer, healer);
}

/**
 * Called when a unit has no target to fight. A healer whose weapon is ready
 * treats wounded allies around it instead of shooting, on the same rhythm, so
 * a squad recovers between fights. Nothing happens if nobody needs healing.
 */
export function treatWounded(state: GameState, healer: Entity): void {
  const weapon = DEFINITIONS[healer.kind].weapon;
  if (
    !HEALERS[healer.kind] ||
    !weapon ||
    !healer.weapon ||
    healer.weapon.nextAttack > state.tick
  )
    return;
  if (heal(state, healer) === 0) return;
  healer.weapon.nextAttack = state.tick + weaponCooldown(state, healer);
  event(state, "heal-pulse", healer, healer);
}
