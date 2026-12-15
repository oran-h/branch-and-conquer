import {
  DEFINITIONS,
  STIM_PRICES,
  STIM_TICKS,
  stimmedCooldown,
} from "@bac/content";
import type { CommandResult, Entity, GameState, PlayerId } from "@bac/shared";
import { availableCredits } from "../commands/available-credits";
import { event } from "../events";

/**
 * Combat Stim (#349): a player pays to make their selected ground armed units
 * fire 1.3x as often for `STIM_TICKS`. The boost is stored as an end tick on
 * each unit (`stimUntil`), so snapshots and replays continue identically.
 */

/** Whether `entity` is boosted on this tick. */
export function isStimmed(
  state: Readonly<GameState>,
  entity: Pick<Entity, "stimUntil">,
): boolean {
  return entity.stimUntil !== undefined && entity.stimUntil > state.tick;
}

/**
 * Ticks until `entity` may fire again after a shot, or a healer pulse again:
 * its definition's cooldown, shortened while boosted. Every place that starts
 * a reload uses this, so the boost never gives a free shot: it only changes
 * reloads that start while it lasts.
 */
export function weaponCooldown(
  state: Readonly<GameState>,
  entity: Entity,
): number {
  const cooldown = DEFINITIONS[entity.kind].weapon!.cooldown;
  return isStimmed(state, entity) ? stimmedCooldown(cooldown) : cooldown;
}

/** Ids already in one of `owner`'s queued boosts, not applied yet. */
function queuedIds(state: Readonly<GameState>, owner: PlayerId): Set<number> {
  const ids = new Set<number>();
  for (const c of state.commands)
    if (c.playerId === owner && c.type === "combat-stim")
      for (const id of c.entityIds) ids.add(id);
  return ids;
}

/**
 * The units a boost of `entityIds` by `owner` would boost now, in id order:
 * the owner's living ground armed units (`STIM_PRICES`) that are not in a
 * tunnel and not boosted already. Duplicates and every other piece are
 * skipped. With `skipQueued`, units in a queued boost are skipped too, so the
 * same unit is never bought twice.
 */
export function stimTargets(
  state: Readonly<GameState>,
  owner: PlayerId,
  entityIds: readonly number[],
  skipQueued = false,
): Entity[] {
  const ids = new Set(entityIds);
  const queued = skipQueued ? queuedIds(state, owner) : new Set<number>();
  return state.entities
    .filter(
      (e) =>
        ids.has(e.id) &&
        !queued.has(e.id) &&
        e.owner === owner &&
        e.health > 0 &&
        !e.tunnel &&
        STIM_PRICES[e.kind] !== undefined &&
        !isStimmed(state, e),
    )
    .sort((a, b) => a.id - b.id);
}

/** What boosting `units` costs: the sum of their prices. */
export function stimPrice(units: readonly Entity[]): number {
  return units.reduce((sum, e) => sum + STIM_PRICES[e.kind]!, 0);
}

export function validateStim(
  state: Readonly<GameState>,
  owner: PlayerId,
  entityIds: unknown,
): CommandResult {
  if (
    !Array.isArray(entityIds) ||
    entityIds.length < 1 ||
    entityIds.length > 200 ||
    entityIds.some((id) => !Number.isSafeInteger(id))
  )
    return { ok: false, reason: "Select at least one unit." };
  if (
    entityIds.some(
      (id) => state.entities.find((e) => e.id === id)?.owner !== owner,
    )
  )
    return { ok: false, reason: "Orders require your own units." };
  const units = stimTargets(state, owner, entityIds as number[], true);
  if (!units.length)
    return { ok: false, reason: "No selected unit can be boosted now." };
  if (availableCredits(state as GameState, owner) < stimPrice(units))
    return { ok: false, reason: "Not enough credits." };
  return { ok: true };
}

/**
 * Boosts the units that are still eligible when the order runs, if the owner
 * can still pay for all of them; otherwise nothing happens and nothing is
 * spent. `nextAttack` is left alone, so activating gives no free shot.
 */
export function applyStim(
  state: GameState,
  owner: PlayerId,
  entityIds: readonly number[],
): void {
  const units = stimTargets(state, owner, entityIds);
  const price = stimPrice(units);
  if (!units.length || state.players[owner].credits < price) return;
  state.players[owner].credits -= price;
  for (const unit of units) {
    unit.stimUntil = state.tick + STIM_TICKS;
    event(state, "combat-stim", unit, unit);
  }
}
