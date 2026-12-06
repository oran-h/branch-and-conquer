import { DEFINITIONS, isInfantry } from "@bac/content";
import type { Entity, GameState } from "@bac/shared";
import { isAirborne } from "../targeting";

/**
 * Pinning (#423): a hit from a weapon with a `pin` (the Attack Dog's bite)
 * holds enemy infantry in place for a short, fixed time. A pinned unit keeps
 * its orders and keeps firing, but does not move until the pin ends. Then no
 * pinning weapon can pin it again until its immunity ends, so dogs cannot
 * chain a soldier in place.
 */

export function isFrozen(state: Readonly<GameState>, entity: Entity): boolean {
  return (entity.frozenUntil ?? 0) > state.tick;
}

/** Whether `entity` is held in place this tick. */
export function isPinned(state: Readonly<GameState>, entity: Entity): boolean {
  return (entity.pinnedUntil ?? 0) > state.tick;
}

/** Whether a pinning hit would pin `target` now. */
export function canBePinned(
  state: Readonly<GameState>,
  target: Entity,
): boolean {
  return (
    target.health > 0 &&
    isInfantry(target.kind) &&
    !target.tunnel &&
    !isAirborne(target) &&
    (target.pinImmuneUntil ?? 0) <= state.tick &&
    (target.freezeImmuneUntil ?? 0) <= state.tick
  );
}

/**
 * Applies `attacker`'s pin to `target` after its hit landed. The first
 * pinning hit in a tick wins: units act in id order, so when two dogs bite
 * the same soldier on one tick, the lower id pins it and the other's bite
 * only does its damage.
 */
export function pinOnHit(
  state: GameState,
  attacker: Entity,
  target: Entity,
): void {
  const pin = DEFINITIONS[attacker.kind].pin;
  if (!pin || attacker.owner === target.owner || !canBePinned(state, target))
    return;
  target.pinnedUntil = state.tick + pin.ticks;
  target.pinImmuneUntil = state.tick + pin.ticks + pin.immunityTicks;
}

/** The longest pin and pin-plus-immunity any weapon gives. */
function longestPin(): { pinned: number; immune: number } {
  let pinned = 0,
    immune = 0;
  for (const def of Object.values(DEFINITIONS))
    if (def.pin) {
      pinned = Math.max(pinned, def.pin.ticks);
      immune = Math.max(immune, def.pin.ticks + def.pin.immunityTicks);
    }
  return { pinned, immune };
}

/**
 * Rejects a snapshot whose pins (#423) no bite could have made: only on
 * infantry, whole ticks, no further ahead than the longest pin and
 * immunity, and a pin never outlasting its immunity.
 */
export function restorePins(state: GameState, entities: Entity[]): void {
  const invalid = () => new Error("Invalid pin in snapshot");
  const longest = longestPin();
  const tick = (value: unknown, ahead: number) =>
    Number.isSafeInteger(value) &&
    (value as number) >= 0 &&
    (value as number) <= state.tick + ahead;
  for (const entity of entities) {
    const pinned = Object.hasOwn(entity, "pinnedUntil"),
      immune = Object.hasOwn(entity, "pinImmuneUntil");
    if (!pinned && !immune) continue;
    if (
      !isInfantry(entity.kind) ||
      pinned !== immune ||
      !tick(entity.pinnedUntil, longest.pinned) ||
      !tick(entity.pinImmuneUntil, longest.immune) ||
      entity.pinnedUntil! > entity.pinImmuneUntil!
    )
      throw invalid();
  }
}

/**
 * Ends a pin early when its unit leaves the field (#423): boarding a Troop
 * Transport or the cable car, going underground, or entering a strongpoint. The immunity it earned
 * stays, so no dog can pin it again at once when it comes back. The pin's
 * end tick becomes this tick, so the snapshot fields stay a valid pair.
 */
export function releasePin(state: Readonly<GameState>, unit: Entity): void {
  if ((unit.pinnedUntil ?? 0) > state.tick) unit.pinnedUntil = state.tick;
}
