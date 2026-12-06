import { TILE, type Point } from "@bac/shared";
import { garrisonAt, garrisonOf } from "@bac/simulation";
import { observed, view } from "../game/session";

let selected: number | null = null;
let map = view.state.map;
let sourceSelection = "";

export function selectedGarrisonId(): number | null {
  if (
    map !== view.state.map ||
    (view.selected.length && view.selected.join(",") !== sourceSelection)
  )
    selected = null;
  if (selected !== null && !garrisonOf(observed(), selected)) selected = null;
  return selected;
}

/** Selecting a shell retains the squad solely for its explicit enter/attack button. */
export function selectGarrisonAt(point: Point): boolean {
  const building = garrisonAt(
    observed(),
    Math.floor(point.x / TILE),
    Math.floor(point.y / TILE),
  );
  selected = building?.id ?? null;
  if (!building) return false;
  map = view.state.map;
  sourceSelection = view.selected.join(",");
  return true;
}

export function clearGarrisonSelection(): void {
  selected = null;
}
