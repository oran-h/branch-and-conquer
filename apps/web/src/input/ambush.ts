import type { GameState, Point } from "@bac/shared";
import { canAmbush } from "@bac/simulation";
import { issue, view } from "../game/session";
import { selectedUnits } from "./selection";
import { enterTargeting, registerTargeting } from "./targeting";

let participants: number[] = [];
let planningFor: GameState | undefined;
let hover: Point | undefined;

export const targetingAmbush = () => participants.length > 0;
export const hoveredAmbush = () => hover;

export function cancelAmbushTargeting(): void {
  participants = [];
  planningFor = undefined;
  hover = undefined;
}
registerTargeting("ambush", cancelAmbushTargeting, targetingAmbush);

export function updateAmbushHover(point: Point | undefined): void {
  hover = targetingAmbush() ? point : undefined;
}

/** Selection changes cancel placement, while already armed squads keep waiting. */
export function checkAmbushSelection(): void {
  if (
    participants.length &&
    (planningFor !== view.state ||
      participants.length !== view.selected.length ||
      participants.some((id) => !view.selected.includes(id)) ||
      view.state.outcome !== "playing")
  )
    cancelAmbushTargeting();
}

export function toggleAmbush(): void {
  if (!view.started || view.paused || view.state.outcome !== "playing") return;
  if (targetingAmbush()) {
    cancelAmbushTargeting();
    view.message = "Ambush targeting cancelled.";
    return;
  }
  const units = selectedUnits();
  if (
    !units.length ||
    units.length !== view.selected.length ||
    !units.every(canAmbush)
  ) {
    view.message = "Select only your armed surface combat units.";
    return;
  }
  enterTargeting("ambush");
  participants = units.map((unit) => unit.id);
  planningFor = view.state;
  view.message = "Click an explored ambush zone. Esc or right click cancels.";
}

export function cancelSelectedAmbush(): void {
  cancelAmbushTargeting();
  const ids = selectedUnits()
    .filter((unit) => unit.ambush)
    .map((unit) => unit.id);
  if (ids.length && issue({ type: "cancel-ambush", entityIds: ids }))
    view.message = "Ambush cancelled. Units resume normal combat.";
}

export function handleAmbushClick(
  button: number,
  dragged: boolean,
  center: Point,
): boolean {
  checkAmbushSelection();
  if (!targetingAmbush()) return false;
  if (button !== 0 || dragged) {
    cancelAmbushTargeting();
    view.message = "Ambush targeting cancelled.";
    return true;
  }
  if (issue({ type: "set-ambush", entityIds: [...participants], center })) {
    cancelAmbushTargeting();
    view.message =
      "Ambush ordered. Squad holds position and fire until a visible enemy enters the zone.";
  }
  return true;
}
