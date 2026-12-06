import { DEFINITIONS } from "@bac/content";
import type { Entity, Point } from "@bac/shared";
import { isUnit } from "@bac/simulation";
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

/** Whether any non-tunnel selected entity is a combat unit able to patrol. */
export function hasPatrolUnit(selected: readonly Entity[]): boolean {
  return selected.some(
    (e) => !e.tunnel && isUnit(e) && DEFINITIONS[e.kind].behavior === "combat",
  );
}

/** Whether Patrol can currently be armed from live simulation/session state. */
export function canPatrol(): boolean {
  if (!view.started || view.paused || view.state.outcome !== "playing") {
    return false;
  }
  const selected = view.state.entities.filter((e) =>
    view.selected.includes(e.id),
  );
  return hasPatrolUnit(selected);
}

/**
 * The P key (#603), next to E (Attack move) and X (Stop): toggles Patrol using
 * the same live eligibility rule as the Patrol button without waiting for the
 * command panel's polling interval.
 */
export function patrolFromShortcut(): void {
  if (!canPatrol()) {
    view.patrolMode = false;
    return;
  }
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
