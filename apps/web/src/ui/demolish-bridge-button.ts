import type { Entity } from "@bac/shared";
import { canDemolish } from "@bac/simulation";
import { observed, view } from "../game/session";
import {
  DEMOLISH_BRIDGE_KEY,
  cancelDemolishBridge,
  targetingDemolishBridge,
  toggleDemolishBridge,
} from "../input/demolish-bridge";
import { $ } from "./dom";

export function demolishBridgeButton(): string {
  return `<button id="demolish-bridge" aria-pressed="false" hidden><span>Demolish bridge</span><kbd>${DEMOLISH_BRIDGE_KEY}</kbd></button>`;
}

export function bindDemolishBridgeButton(): void {
  $("demolish-bridge").addEventListener("click", toggleDemolishBridge);
}

export function updateDemolishBridgeButton(selected: Entity[]): void {
  const button = $<HTMLButtonElement>("demolish-bridge");
  const able = selected.some(
    (e) => e.owner === 0 && !e.tunnel && canDemolish(e.kind),
  );
  // Only on battlefields with a bridge still standing, as far as the player
  // knows: a collapse on unexplored ground must not hide the button.
  const shown = able && observed().bridges.some((span) => span.health > 0);
  if (!shown && targetingDemolishBridge()) {
    cancelDemolishBridge();
    view.message = "Demolish bridge cancelled.";
  }
  const targeting = targetingDemolishBridge();
  button.hidden = !shown;
  button.setAttribute("aria-pressed", String(targeting));
  button.classList.toggle("active", targeting);
  if (!shown) return;
  button.disabled =
    !view.started || view.paused || view.state.outcome !== "playing";
  button.title = view.paused
    ? "Resume the match to demolish a bridge."
    : "Order the selected units to destroy a bridge. Its tiles become water: ground units must cross elsewhere, ships still pass.";
  button.setAttribute("aria-description", button.title);
}
