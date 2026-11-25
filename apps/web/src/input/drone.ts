import { TILE, type Entity, type Point } from "@bac/shared";
import { DRONE_BLAST_TILES } from "@bac/content";
import { droneAvailability } from "@bac/simulation";
import { issue, view } from "../game/session";
import { enterTargeting, registerTargeting } from "./targeting";

/**
 * Aiming a strike drone (#159): with the headquarters selected, the Strike
 * drone button enters targeting; a left click on the battlefield launches at
 * that tile, and right click or Escape cancels. Mutually exclusive with the
 * airstrike and building placement through `enterTargeting`.
 */

let targetingHQ: number | undefined;

function selectedHQ(): Entity | undefined {
  if (view.selected.length !== 1) return undefined;
  return view.state.entities.find(
    (e) =>
      e.id === view.selected[0] && e.owner === 0 && e.kind === "headquarters",
  );
}

const DRONE_PROMPT =
  "Click explored ground to target the strike drone. Escape or right click cancels.";
const DRONE_CANCELLED = "Strike drone cancelled.";

export function targetingDrone(): boolean {
  if (
    targetingHQ !== undefined &&
    (selectedHQ()?.id !== targetingHQ || view.state.outcome !== "playing")
  ) {
    targetingHQ = undefined;
    // The headquarters is no longer selected (#507): stop asking for a
    // target, but keep any newer message, such as the match result.
    if (view.message === DRONE_PROMPT) view.message = DRONE_CANCELLED;
  }
  return targetingHQ !== undefined;
}

export function cancelDrone(): void {
  targetingHQ = undefined;
}
registerTargeting("drone", cancelDrone);

/** While aiming, the blast area a click at `world` would hit, in tiles. */
export function droneAim(
  world: Point | undefined,
): { tileX: number; tileY: number }[] {
  if (!world || !targetingDrone()) return [];
  const centerX = Math.floor(world.x / TILE),
    centerY = Math.floor(world.y / TILE);
  const { width, height } = view.state.map;
  if (centerX < 0 || centerY < 0 || centerX >= width || centerY >= height)
    return [];
  const tiles = [];
  for (let dy = -DRONE_BLAST_TILES; dy <= DRONE_BLAST_TILES; dy++)
    for (let dx = -DRONE_BLAST_TILES; dx <= DRONE_BLAST_TILES; dx++) {
      const tileX = centerX + dx,
        tileY = centerY + dy;
      if (tileX >= 0 && tileY >= 0 && tileX < width && tileY < height)
        tiles.push({ tileX, tileY });
    }
  return tiles;
}

export function toggleDrone(): void {
  if (targetingDrone()) {
    cancelDrone();
    view.message = DRONE_CANCELLED;
    return;
  }
  const hq = selectedHQ();
  if (!hq || !view.started || view.paused || view.state.outcome !== "playing")
    return;
  const result = droneAvailability(view.state, 0, hq.id);
  if (!result.ok) {
    view.message = result.reason;
    return;
  }
  enterTargeting("drone");
  targetingHQ = hq.id;
  view.message = DRONE_PROMPT;
}

export function handleDroneClick(
  button: number,
  dragged: boolean,
  destination: Point,
): boolean {
  if (!targetingDrone() || targetingHQ === undefined) return false;
  if (button === 2) {
    cancelDrone();
    view.message = DRONE_CANCELLED;
  } else if (button === 0 && !dragged) {
    if (
      issue({
        type: "launch-drone",
        headquartersId: targetingHQ,
        tileX: Math.floor(destination.x / TILE),
        tileY: Math.floor(destination.y / TILE),
      })
    ) {
      cancelDrone();
      view.message = "Strike drone launched.";
    }
  }
  return true;
}
