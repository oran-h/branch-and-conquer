import type { Entity, Point } from "@bac/shared";
import { DEFINITIONS } from "@bac/content";
import { isUnit } from "@bac/simulation";
import { issue, observed, view } from "../game/session";
import { selectedUnits } from "./selection";
import { enterTargeting, registerTargeting } from "./targeting";

/** Screen-space drag distance (px) required before right-drag enters line deployment. */
export const LINE_DRAG_THRESHOLD_PX = 18;

export type LineDeployPhase = "idle" | "armed" | "picking-end" | "dragging";

export interface LinePreviewState {
  start: Point;
  end: Point;
  attackMove: boolean;
  units: Entity[];
}

let phase: LineDeployPhase = "idle";
let startWorld: Point | null = null;
let endWorld: Point | null = null;
let attackMove = false;
let queued = false;

registerTargeting("line-deploy", cancelLineDeploy, () => phase !== "idle");

export function lineDeployPhase(): LineDeployPhase {
  return phase;
}

export function targetingLineDeploy(): boolean {
  return phase === "armed" || phase === "picking-end";
}

export function draggingLineDeploy(): boolean {
  return phase === "dragging";
}

export function cancelLineDeploy(): void {
  phase = "idle";
  startWorld = null;
  endWorld = null;
  attackMove = false;
  queued = false;
}

/** Toggles two-click Deploy Line mode (shared by the sidebar button and the L key). */
export function toggleLineDeploy(): void {
  if (phase === "armed" || phase === "picking-end") {
    cancelLineDeploy();
    return;
  }
  if (!selectedUnits().length) return;
  const preserveAttack = view.attackMode;
  enterTargeting("line-deploy");
  phase = "armed";
  startWorld = null;
  endWorld = null;
  attackMove = preserveAttack;
  queued = false;
}

/** Enters live right-mouse-drag line deployment after passing the screen threshold. */
export function beginRightDragLineDeploy(
  start: Point,
  current: Point,
  isAttackMove: boolean,
  isQueued: boolean,
): boolean {
  if (!selectedUnits().length) return false;
  phase = "dragging";
  startWorld = start;
  endWorld = current;
  attackMove = isAttackMove;
  queued = isQueued;
  return true;
}

/** Updates the live endpoint while dragging or picking the second click. */
export function updateLineDeployHover(world: Point | undefined): void {
  if (phase !== "picking-end" && phase !== "dragging") return;
  endWorld = world ?? null;
}

function commitLineDeployment(
  start: Point,
  end: Point,
  isAttackMove: boolean,
  isQueued: boolean,
): boolean {
  const units = selectedUnits().filter(
    (e) => !isAttackMove || DEFINITIONS[e.kind].behavior !== "intercept",
  );
  if (!units.length) {
    view.message = "Select units before issuing a line deployment.";
    return false;
  }
  const type = isAttackMove ? "attack-move" : "move";
  const accepted = issue({
    type,
    entityIds: units.map((e) => e.id),
    destination: start,
    lineEnd: end,
    ...(isQueued ? { queued: true } : {}),
  });
  if (accepted) {
    view.message = isAttackMove
      ? "Attack-move line deployment ordered."
      : "Line deployment ordered.";
  }
  return accepted;
}

/** Handles clicks during two-click Deploy Line mode. */
export function handleLineDeployClick(
  button: number,
  dragging: boolean,
  destination: Point,
  shiftKey: boolean,
): boolean {
  if (phase !== "armed" && phase !== "picking-end") return false;
  if (button === 2) {
    cancelLineDeploy();
    view.message = "Line deployment cancelled.";
    return true;
  }
  if (button === 0 && !dragging) {
    if (phase === "armed") {
      startWorld = destination;
      endWorld = destination;
      queued = shiftKey;
      phase = "picking-end";
      return true;
    }
    if (phase === "picking-end" && startWorld) {
      const start = startWorld;
      const am = attackMove;
      const q = queued || shiftKey;
      cancelLineDeploy();
      commitLineDeployment(start, destination, am, q);
      view.attackMode = false;
      return true;
    }
  }
  return true;
}

/** Commits right-mouse-drag line deployment on pointer release. */
export function finishRightDragLineDeploy(
  end: Point,
  shiftKey: boolean,
): boolean {
  if (phase !== "dragging" || !startWorld) return false;
  const start = startWorld;
  const am = attackMove;
  const q = queued || shiftKey;
  cancelLineDeploy();
  const accepted = commitLineDeployment(start, end, am, q);
  view.attackMode = false;
  return accepted;
}

/** Returns the active FoW-safe preview data for BattlefieldRenderer, or null when idle. */
export function activeLinePreview(): LinePreviewState | null {
  if ((phase !== "picking-end" && phase !== "dragging") || !startWorld) {
    return null;
  }
  const end = endWorld ?? startWorld;
  const obs = observed();
  const units = obs.entities.filter(
    (e) =>
      e.owner === 0 &&
      !e.tunnel &&
      isUnit(e) &&
      view.selected.includes(e.id) &&
      (!attackMove || DEFINITIONS[e.kind].behavior !== "intercept"),
  );
  if (!units.length) return null;
  return { start: startWorld, end, attackMove, units };
}
