import type { CommandResult, GameCommand, GameState } from "@bac/shared";
import { setOrder } from "../orders";
import { canEnterRepairDepot, repairDepotOf } from "../systems/repair-depot";

type EnterRepairDepotCommand = Extract<
  GameCommand,
  { type: "enter-repair-depot" }
>;

/**
 * Sending vehicles into a Repair Depot (#747): the player's own finished
 * depot and their own damaged ground vehicles, each named once. The bay is
 * only taken on arrival, so several vehicles may be sent at once: the first
 * to arrive enters and the others wait beside it for their turn.
 */
export function validateEnterRepairDepot(
  state: GameState,
  owner: number,
  ids: unknown,
  depotId: unknown,
): CommandResult {
  if (!repairDepotOf(state, owner, depotId))
    return { ok: false, reason: "Select your finished Repair Depot." };
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > 200)
    return { ok: false, reason: "Select your damaged vehicles." };
  const seen = new Set<number>();
  for (const id of ids) {
    const unit = state.entities.find((e) => e.id === id && e.owner === owner);
    if (!unit || seen.has(unit.id))
      return { ok: false, reason: "Select your damaged vehicles." };
    if (unit.passengers?.length)
      return {
        ok: false,
        reason: "Unload the Troop Transport before repairs.",
      };
    if (!canEnterRepairDepot(unit))
      return {
        ok: false,
        reason: "Only ground vehicles can enter the Repair Depot.",
      };
    if (unit.health >= unit.maxHealth)
      return { ok: false, reason: "Already at full health." };
    seen.add(unit.id);
  }
  return { ok: true };
}

export function applyEnterRepairDepot(
  state: GameState,
  command: EnterRepairDepotCommand,
): void {
  if (
    !validateEnterRepairDepot(
      state,
      command.playerId,
      command.entityIds,
      command.depotId,
    ).ok
  )
    return;
  for (const id of command.entityIds) {
    const unit = state.entities.find((e) => e.id === id)!;
    setOrder(unit, { type: "enter-repair-depot", depotId: command.depotId });
  }
}
