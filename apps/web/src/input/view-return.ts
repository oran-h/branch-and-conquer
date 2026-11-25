import type { BattlefieldCamera } from "../camera/BattlefieldCamera";
import type { Point } from "@bac/shared";
import { view } from "../game/session";
import { targetingAirstrike } from "./airstrike";
import { placingBuilding } from "./building";
import { selectHeadquarters } from "./selection";
import { placingTunnel } from "./tunnels";

/** Shown when a jump to headquarters leaves a view the player can return to. */
export const RETURN_HINT = "Press B to return to your previous view.";

/**
 * Sets the status line unless a click-to-target action or attack-move is in
 * progress: its instruction stays visible (attack-move replaces the status
 * line anyway), and the camera still moves.
 */
function say(message: string): void {
  if (
    placingBuilding() ||
    placingTunnel() ||
    targetingAirstrike() ||
    view.attackMode
  )
    return;
  view.message = message;
}

/** Centre on headquarters, remembering the view left. */
export function jumpToHeadquarters(camera: BattlefieldCamera): void {
  if (camera.jumpToHeadquarters()) say(RETURN_HINT);
}

/**
 * H and the Headquarters button (#127): select the headquarters, so its
 * production keys work straight away, and centre on it. The result screen's
 * battlefield inspection keeps the selection it shows.
 */
export function goToHeadquarters(camera: BattlefieldCamera): void {
  if (!view.inspectingResult) selectHeadquarters();
  jumpToHeadquarters(camera);
}

/** An event-feed line: centre on where it happened, remembering the view left. */
export function jumpToPoint(camera: BattlefieldCamera, at: Point): void {
  if (camera.jumpToPoint(at)) say(RETURN_HINT);
}

/**
 * A double press of a control group (#438): centre on it, remembering the
 * view left, and keep the group's selection message beside the B hint.
 */
export function jumpToGroup(camera: BattlefieldCamera, at: Point): void {
  if (camera.jumpToPoint(at)) say(`${view.message} ${RETURN_HINT}`);
}

/** B: return to the view left by the last jump to headquarters (#130). */
export function returnToPreviousView(camera: BattlefieldCamera): void {
  say(
    camera.returnToSavedView()
      ? "Returned to your previous view."
      : "No view to return to. H or the Headquarters button saves one.",
  );
}
