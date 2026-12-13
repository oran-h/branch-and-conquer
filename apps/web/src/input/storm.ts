import { TILE, type Entity, type Point } from "@bac/shared";
import { stormAvailability, stormTiles } from "@bac/simulation";
import { issue, view } from "../game/session";
import { enterTargeting, registerTargeting } from "./targeting";

let targetingBeacon: number | undefined;

function selectedBeacon(): Entity | undefined {
  if (view.selected.length !== 1) return undefined;
  return view.state.entities.find(
    (e) =>
      e.id === view.selected[0] && e.owner === 0 && e.kind === "storm-beacon",
  );
}

/** Whether the player is choosing where to call a storm. */
export function targetingStorm(): boolean {
  if (
    targetingBeacon !== undefined &&
    (selectedBeacon()?.id !== targetingBeacon ||
      view.state.outcome !== "playing")
  )
    targetingBeacon = undefined;
  return targetingBeacon !== undefined;
}

export function cancelStorm(): void {
  targetingBeacon = undefined;
}
registerTargeting("storm", cancelStorm, targetingStorm);

/** While aiming, the tiles a click at `world` would strike (local preview only). */
export function stormAim(
  world: Point | undefined,
): { tileX: number; tileY: number }[] {
  if (!world || !targetingStorm()) return [];
  const tileX = Math.floor(world.x / TILE),
    tileY = Math.floor(world.y / TILE);
  const { width, height } = view.state.map;
  if (tileX < 0 || tileY < 0 || tileX >= width || tileY >= height) return [];
  return stormTiles(view.state, tileX, tileY);
}

export function toggleStorm(): void {
  if (targetingStorm()) {
    cancelStorm();
    view.message = "Storm cancelled.";
    return;
  }
  const beacon = selectedBeacon();
  if (
    !beacon ||
    !view.started ||
    view.paused ||
    view.state.outcome !== "playing"
  )
    return;
  const result = stormAvailability(view.state, 0, beacon.id);
  if (!result.ok) {
    view.message = result.reason;
    return;
  }
  enterTargeting("storm");
  targetingBeacon = beacon.id;
  view.message =
    "Click anywhere on the map to call the storm. Escape or right click cancels.";
}

export function handleStormClick(
  button: number,
  dragged: boolean,
  destination: Point,
): boolean {
  if (!targetingStorm() || targetingBeacon === undefined) return false;
  if (button === 2) {
    cancelStorm();
    view.message = "Storm cancelled.";
  } else if (button === 0 && !dragged) {
    if (
      issue({
        type: "storm-strike",
        beaconId: targetingBeacon,
        tileX: Math.floor(destination.x / TILE),
        tileY: Math.floor(destination.y / TILE),
      })
    ) {
      cancelStorm();
      view.message = "Storm called. Impact in 3 seconds.";
    }
  }
  return true;
}
