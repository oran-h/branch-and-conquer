import type { Point } from "@bac/shared";
import { issue, view } from "../game/session";
import { selectedUnits } from "./selection";
import { enterTargeting, registerTargeting } from "./targeting";

registerTargeting("patrol", () => {
  view.patrolMode = false;
});

/**
 * The P key (#603), next to E (Attack move) and X (Stop): does what clicking the Patrol button does, and only while that
 * button is enabled (combat units selected, match started, running and not
 * paused), so the key and the button always follow the same rules.
 */
export function patrolFromShortcut(): void {
  const button = document.getElementById("patrol");
  if (!(button instanceof HTMLButtonElement) || button.disabled) return;
  togglePatrol();
}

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
