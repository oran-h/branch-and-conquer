import { DEFINITIONS } from "@bac/content";
import type { CommandResult, Entity, GameState, PlayerId } from "@bac/shared";
import { headquarters } from "../entities";
import { startRearm } from "../systems/uav";

/**
 * Sending UAVs home to rearm early (#589): each must be the player's own
 * living UAV, not already on its way or rearming, and short of a full load,
 * and the player needs a headquarters to rearm at.
 */
export function validateRearm(
  state: GameState,
  owner: PlayerId,
  ids: unknown,
): CommandResult & { uavs?: Entity[] } {
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > 200)
    return { ok: false, reason: "Select your UAV." };
  const uavs: Entity[] = [];
  for (const id of ids) {
    const uav = state.entities.find(
      (e) => e.id === id && e.owner === owner && e.health > 0 && e.uav,
    );
    if (!uav || uavs.includes(uav))
      return { ok: false, reason: "Select your UAV." };
    if (uav.uav!.returning)
      return { ok: false, reason: "The UAV is already rearming." };
    if (uav.uav!.munitions >= DEFINITIONS[uav.kind].munitions!.load)
      return { ok: false, reason: "The UAV is fully armed." };
    uavs.push(uav);
  }
  const hq = headquarters(state, owner);
  if (!hq || hq.health <= 0)
    return { ok: false, reason: "No headquarters to rearm at." };
  return { ok: true, uavs };
}

export function applyRearm(
  state: GameState,
  owner: PlayerId,
  ids: number[],
): void {
  const result = validateRearm(state, owner, ids);
  if (!result.ok) return;
  for (const uav of result.uavs!) startRearm(uav);
}
