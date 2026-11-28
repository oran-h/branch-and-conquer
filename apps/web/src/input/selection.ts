import type { Entity } from "@bac/shared";
import { canMove, DEFINITIONS } from "@bac/content";
import { canHoldPosition, headquarters } from "@bac/simulation";
import { view, issue } from "../game/session";
import { idleCombatUnits } from "./idle-combat-units";
export function stopSelected(): void {
  const ids = selectedUnits().map((e) => e.id);
  if (ids.length) issue({ type: "stop", entityIds: ids });
}

/**
 * Orders eligible selected combat units to hold position (shared by the Hold
 * button and Shift+X). Non-combat units and loitering UAVs keep their current
 * orders untouched.
 */
export function holdSelected(): boolean {
  const ids = selectedUnits()
    .filter(canHoldPosition)
    .map((e) => e.id);
  if (!ids.length) return false;
  view.attackMode = false;
  view.patrolMode = false;
  const accepted = issue({ type: "hold-position", entityIds: ids });
  if (accepted) view.message = "Holding position.";
  return accepted;
}

export function selectedUnits(): Entity[] {
  return view.state.entities.filter(
    (e) => view.selected.includes(e.id) && !e.tunnel && canMove(e.kind),
  );
}

export function selectArmy(): void {
  view.selected = view.state.entities
    .filter(
      (e) =>
        e.owner === 0 &&
        !e.tunnel &&
        canMove(e.kind) &&
        DEFINITIONS[e.kind].behavior === "combat",
    )
    .map((e) => e.id);
}
export function selectIdleCombatUnits(): void {
  const ids = idleCombatUnits(view.state.entities).map((unit) => unit.id);
  if (ids.length === 0) return;
  view.selected = ids;
}

export function selectHeadquarters(): void {
  const hq = headquarters(view.state, 0);
  view.selected = hq ? [hq.id] : [];
}
