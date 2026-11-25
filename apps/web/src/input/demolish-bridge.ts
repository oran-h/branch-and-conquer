import { TILE, type Point } from "@bac/shared";
import { bridgeAt, canDemolish } from "@bac/simulation";
import { issue, observed, view } from "../game/session";
import { enterTargeting, registerTargeting } from "./targeting";
import { selectedUnits } from "./selection";

/**
 * Demolish bridge (#594): an explicit targeting mode, like Clear obstacle.
 * A right click on a bridge stays a move and attack-move keeps crossing it,
 * so a bridge is only ever attacked when the player chooses this mode.
 */

/** The key that toggles Demolish bridge; shown on its button. */
export const DEMOLISH_BRIDGE_KEY = "J";

let active = false;
let hover: { tileX: number; tileY: number } | null = null;

export function targetingDemolishBridge(): boolean {
  return active;
}

export function hoveredDemolishTile(): { tileX: number; tileY: number } | null {
  return hover;
}

export function cancelDemolishBridge(): void {
  active = false;
  hover = null;
}

registerTargeting("demolish-bridge", cancelDemolishBridge);

export function updateDemolishHover(world: Point | undefined): void {
  if (!active || !world) {
    hover = null;
    return;
  }
  hover = {
    tileX: Math.floor(world.x / TILE),
    tileY: Math.floor(world.y / TILE),
  };
}

export function selectedDemolishers() {
  return selectedUnits().filter((e) => !e.tunnel && canDemolish(e.kind));
}

export function toggleDemolishBridge(): void {
  if (!view.started || view.paused || view.state.outcome !== "playing") return;
  if (active) {
    cancelDemolishBridge();
    view.message = "Demolish bridge cancelled.";
    return;
  }
  if (!selectedDemolishers().length) {
    view.message = "Select armed ground-attack units to demolish a bridge.";
    return;
  }
  enterTargeting("demolish-bridge");
  active = true;
  view.message = "Click a bridge to demolish. Esc cancels.";
}

export function handleDemolishClick(
  button: number,
  dragged: boolean,
  destination: Point,
): boolean {
  if (!active) return false;
  const units = selectedDemolishers();
  if (button !== 0 || dragged || !units.length) {
    cancelDemolishBridge();
    view.message = "Demolish bridge cancelled.";
    return true;
  }
  const span = bridgeAt(
    observed(),
    Math.floor(destination.x / TILE),
    Math.floor(destination.y / TILE),
  );
  if (!span) {
    view.message = "Click an intact bridge. Esc cancels.";
    return true;
  }
  if (
    issue({
      type: "attack-bridge",
      entityIds: units.map((e) => e.id),
      bridgeId: span.id,
    })
  ) {
    view.message = "Attacking the bridge.";
    cancelDemolishBridge();
  }
  return true;
}
