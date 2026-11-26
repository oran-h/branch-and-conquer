import type { Entity } from "@bac/shared";
import { DEFINITIONS } from "@bac/content";
import { headquarters, isUnit } from "@bac/simulation";
import { view, issue } from "../game/session";
import { idleCombatUnits } from "./idle-combat-units";
export function stopSelected(): void {
  const ids = selectedUnits().map((e) => e.id);
  if (ids.length) issue({ type: "stop", entityIds: ids });
}

export function selectedUnits(): Entity[] {
  return view.state.entities.filter(
    (e) => view.selected.includes(e.id) && !e.tunnel && isUnit(e),
  );
}

export function selectArmy(): void {
  view.selected = view.state.entities
    .filter(
      (e) =>
        e.owner === 0 &&
        !e.tunnel &&
        isUnit(e) &&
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
