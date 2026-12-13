import { TILE, type Point } from "@bac/shared";
import { DEFINITIONS } from "@bac/content";
import { issue, view } from "../game/session";
import { enterTargeting, registerTargeting } from "./targeting";
import { selectedUnits } from "./selection";

let active = false;
let hover: { tileX: number; tileY: number } | null = null;

export function targetingClearObstacle(): boolean {
  return active;
}

export function hoveredClearTile(): { tileX: number; tileY: number } | null {
  return hover;
}

export function cancelClearObstacle(): void {
  active = false;
  hover = null;
}

registerTargeting(
  "clear-obstacle",
  cancelClearObstacle,
  targetingClearObstacle,
);

export function updateClearHover(world: Point | undefined): void {
  if (!active || !world) {
    hover = null;
    return;
  }
  hover = {
    tileX: Math.floor(world.x / TILE),
    tileY: Math.floor(world.y / TILE),
  };
}

export function selectedBulldozers() {
  return selectedUnits().filter(
    (e) => DEFINITIONS[e.kind].behavior === "clear",
  );
}

export function toggleClearObstacle(): void {
  if (!view.started || view.paused || view.state.outcome !== "playing") return;
  if (active) {
    cancelClearObstacle();
    view.message = "Clear obstacle cancelled.";
    return;
  }
  if (!selectedBulldozers().length) {
    view.message = "Select a Bulldozer to clear obstacles.";
    return;
  }
  enterTargeting("clear-obstacle");
  active = true;
  view.message = "Click a rock obstacle or enemy trench to clear. Esc cancels.";
}

export function handleClearClick(
  button: number,
  dragged: boolean,
  destination: Point,
): boolean {
  if (!active) return false;
  if (button !== 0 || dragged) {
    cancelClearObstacle();
    view.message = "Clear obstacle cancelled.";
    return true;
  }
  const bulldozers = selectedBulldozers();
  if (!bulldozers.length) {
    cancelClearObstacle();
    view.message = "Clear obstacle cancelled.";
    return true;
  }
  const tileX = Math.floor(destination.x / TILE);
  const tileY = Math.floor(destination.y / TILE);
  if (
    issue({
      type: "clear-obstacle",
      entityIds: bulldozers.map((e) => e.id),
      tileX,
      tileY,
    })
  ) {
    view.message = "Bulldozer clearing obstacle.";
    cancelClearObstacle();
  }
  return true;
}
