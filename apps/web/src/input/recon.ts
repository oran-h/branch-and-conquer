import { TILE, type Entity, type Point, type RouteTile } from "@bac/shared";
import { RECON_MAX_WAYPOINTS, RECON_MIN_WAYPOINTS } from "@bac/content";
import { headquarters, reconAvailability } from "@bac/simulation";
import { issue, refuse, view } from "../game/session";
import { enterTargeting, registerTargeting } from "./targeting";

/**
 * Planning a recon drone's route (#370): while the player's own headquarters
 * is alive, with or without a selection (#943), the Recon drone button enters
 * route planning from it. Each left click on the
 * battlefield adds a waypoint (two to four); Enter launches, Backspace removes
 * the last waypoint, and right click or Escape cancels without spending
 * anything. The fourth waypoint launches at once. Mutually exclusive with the
 * other click-to-target actions through `enterTargeting`.
 */

let planningHQ: number | undefined;
let waypoints: RouteTile[] = [];

function ownHQ() {
  return headquarters(view.state, 0);
}

export function planningRecon(): boolean {
  if (
    planningHQ !== undefined &&
    (ownHQ()?.id !== planningHQ || view.state.outcome !== "playing")
  )
    cancelRecon();
  return planningHQ !== undefined;
}

export function cancelRecon(): void {
  planningHQ = undefined;
  waypoints = [];
}
registerTargeting("recon", cancelRecon, planningRecon);

/** The waypoints placed so far, for the route preview. */
export function reconWaypoints(): readonly RouteTile[] {
  return planningRecon() ? waypoints : [];
}

/** The headquarters the planned route starts from. */
export function reconOrigin(): Entity | undefined {
  return planningRecon()
    ? view.state.entities.find((e) => e.id === planningHQ)
    : undefined;
}

function prompt(): string {
  const placed = waypoints.length;
  if (placed < RECON_MIN_WAYPOINTS)
    return `Click waypoint ${placed + 1} of the recon route (${RECON_MIN_WAYPOINTS}–${RECON_MAX_WAYPOINTS}). Escape or right click cancels.`;
  return `Click another waypoint, or press Enter to launch (${placed} of ${RECON_MAX_WAYPOINTS}). Backspace removes the last one.`;
}

export function toggleRecon(): void {
  if (planningRecon()) {
    cancelRecon();
    view.message = "Recon drone cancelled.";
    return;
  }
  const hq = ownHQ();
  if (!hq || !view.started || view.paused || view.state.outcome !== "playing")
    return;
  const result = reconAvailability(view.state, 0, hq.id);
  if (!result.ok) {
    refuse(result.reason);
    return;
  }
  enterTargeting("recon");
  planningHQ = hq.id;
  waypoints = [];
  view.message = prompt();
}

/** Launches the planned route if it has enough waypoints. */
export function confirmRecon(): boolean {
  if (!planningRecon() || planningHQ === undefined) return false;
  if (waypoints.length < RECON_MIN_WAYPOINTS) {
    view.message = prompt();
    return true;
  }
  if (
    issue({
      type: "launch-recon",
      headquartersId: planningHQ,
      route: waypoints.map(({ tileX, tileY }) => ({ tileX, tileY })),
    })
  ) {
    cancelRecon();
    view.message = "Recon drone launched.";
  }
  return true;
}

/** Removes the last waypoint; true when route planning handled the key. */
export function undoReconWaypoint(): boolean {
  if (!planningRecon()) return false;
  waypoints.pop();
  view.message = prompt();
  return true;
}

export function handleReconClick(
  button: number,
  dragged: boolean,
  destination: Point,
): boolean {
  if (!planningRecon()) return false;
  if (button === 2) {
    cancelRecon();
    view.message = "Recon drone cancelled.";
  } else if (button === 0 && !dragged) {
    const tileX = Math.floor(destination.x / TILE),
      tileY = Math.floor(destination.y / TILE);
    const { width, height } = view.state.map;
    if (tileX < 0 || tileY < 0 || tileX >= width || tileY >= height)
      return true;
    waypoints.push({ tileX, tileY });
    if (waypoints.length >= RECON_MAX_WAYPOINTS) confirmRecon();
    else view.message = prompt();
  }
  return true;
}
