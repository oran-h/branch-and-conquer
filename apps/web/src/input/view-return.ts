import type { BattlefieldCamera } from "../camera/BattlefieldCamera";
import type { Point } from "@bac/shared";
import { eventFeed } from "../game/event-feed";
import { latestAlert } from "../game/latest-alert";
import { view } from "../game/session";
import { formatMatchTime } from "../ui/match-summary";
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
 * U (#641): centre on the newest attack or loss of the last 30 seconds. B
 * returns to the view before the first U, even when U is pressed again for a
 * newer alert without moving the camera in between. It always says what it
 * jumped to, so a second press at the same alert is not silent, and offers B
 * only when the camera moved, since that is when a view was saved or kept.
 */
export function jumpToLatestAlert(camera: BattlefieldCamera): void {
  if (!view.started || view.state.outcome !== "playing") return;
  const alert = latestAlert(eventFeed.history(), view.state.tick);
  if (!alert) {
    say("No attacks or losses in the last 30 seconds.");
    return;
  }
  const label = `${alert.text} (${formatMatchTime(alert.tick)}).`;
  say(camera.jumpToAlert(alert.at) ? `${label} ${RETURN_HINT}` : label);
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
