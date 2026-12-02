import type { Point } from "@bac/shared";
import { issue, view } from "../game/session";
import { selectedUnits } from "./selection";
import { enterTargeting, registerTargeting } from "./targeting";

registerTargeting(
  "patrol",
  () => {
    view.patrolMode = false;
  },
  () => view.patrolMode,
);

export function togglePatrol(): void {
  if (view.patrolMode) {
    view.patrolMode = false;
    return;
  }
  enterTargeting("patrol");
  view.patrolMode = true;
}

export function handlePatrolClick(
  button: number,
  dragging: boolean,
  destination: Point,
): boolean {
  if (!view.patrolMode) return false;
  if (button === 2) view.patrolMode = false;
  if (button === 0 && !dragging) {
    view.patrolMode = false;
    issue({
      type: "patrol",
      entityIds: selectedUnits().map(({ id }) => id),
      destination,
    });
  }
  return true;
}
