import type { Entity, PlayerId } from "@bac/shared";
import { DEFINITIONS } from "@bac/content";

/**
 * The selected Engineers a right click on `target` sends to capture it
 * (#142): all of them when the target is another player's building, none
 * otherwise. Whether that building may be captured is the capture
 * command's own check, so a refusal (the headquarters, a building site)
 * reaches the player with its reason. Armed units in the same selection
 * still take their ordinary attack.
 */
export function engineersToCapture(
  units: readonly Entity[],
  target: Entity | undefined,
  player: PlayerId,
): Entity[] {
  if (
    !target ||
    target.owner === player ||
    DEFINITIONS[target.kind].category !== "building"
  )
    return [];
  return units.filter((unit) => unit.kind === "engineer");
}
