import type { Point } from "@bac/shared";
import { issue, view } from "../game/session";
import { rallySelectedHeadquarters } from "./rally";
import { selectedUnits } from "./selection";

/**
 * Issues a move or armed attack-move command for currently selected units (or
 * sets the selected headquarters' rally point when no units are selected).
 * Supports Shift-queuing when `queued` is true.
 */
export function issueGroundOrder(destination: Point, queued = false): boolean {
  const units = selectedUnits();
  if (!units.length) {
    const rally = view.attackMode
      ? undefined
      : rallySelectedHeadquarters(destination);
    if (rally !== undefined) return rally;
    view.message = "Select units before issuing an order.";
    return false;
  }
  const type = view.attackMode ? "attack-move" : "move";
  const accepted = issue({
    type,
    entityIds: units.map((e) => e.id),
    destination,
    ...(queued ? { queued: true } : {}),
  });
  view.attackMode = false;
  return accepted;
}
