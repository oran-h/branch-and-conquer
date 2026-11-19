import type { CommandResult, Entity, GameState, PlayerId } from "@bac/shared";
import {
  DEFINITIONS,
  RALLY_CRY_COOLDOWN_TICKS,
  RALLY_CRY_RADIUS,
  RALLY_CRY_RELOAD_PERCENT,
  RALLY_CRY_TICKS,
} from "@bac/content";
import { distance } from "../geometry";
import { event } from "../events";

/** Whether a unit is rallied on this tick. */
export function rallied(state: Readonly<GameState>, unit: Entity): boolean {
  return (unit.rallyUntilTick ?? 0) > state.tick;
}

/** A shot's reload: shortened while the shooter is rallied. */
export function reloadTicks(state: Readonly<GameState>, unit: Entity): number {
  const cooldown = DEFINITIONS[unit.kind].cooldown;
  return rallied(state, unit)
    ? Math.max(1, Math.ceil((cooldown * RALLY_CRY_RELOAD_PERCENT) / 100))
    : cooldown;
}

/** Ticks until `commander` can rally again (0 when ready). */
export function rallyCryRemaining(
  state: Readonly<GameState>,
  commander: Entity,
): number {
  return Math.max(0, (commander.nextAbilityTick ?? 0) - state.tick);
}

/** Shared by validation, execution, the button and any opponent strategy. */
export function rallyCryCheck(
  state: Readonly<GameState>,
  owner: PlayerId,
  commanderId: unknown,
  includeQueued = true,
): CommandResult {
  const commander = state.entities.find(
    (e) =>
      e.id === commanderId &&
      e.kind === "commander" &&
      e.owner === owner &&
      e.health > 0,
  );
  if (!commander) return { ok: false, reason: "Select your Field Commander." };
  if (rallyCryRemaining(state, commander) > 0)
    return { ok: false, reason: "Rally Cry is recovering." };
  if (
    includeQueued &&
    state.commands.some(
      (c) =>
        c.type === "rally-cry" &&
        c.playerId === owner &&
        c.commanderId === commanderId,
    )
  )
    return { ok: false, reason: "Rally Cry is already ordered." };
  return { ok: true };
}

/** Rallies the Commander and every friendly combat unit around it. */
export function rallyCry(
  state: GameState,
  owner: PlayerId,
  commanderId: number,
): void {
  if (!rallyCryCheck(state, owner, commanderId, false).ok) return;
  const commander = state.entities.find((e) => e.id === commanderId)!;
  commander.nextAbilityTick = state.tick + RALLY_CRY_COOLDOWN_TICKS;
  for (const unit of state.entities)
    if (
      unit.owner === owner &&
      unit.health > 0 &&
      DEFINITIONS[unit.kind].behavior === "combat" &&
      distance(unit, commander) <= RALLY_CRY_RADIUS
    )
      unit.rallyUntilTick = state.tick + RALLY_CRY_TICKS;
  event(state, "rally-cry", commander, commander);
}
