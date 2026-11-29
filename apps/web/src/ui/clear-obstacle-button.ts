import type { Entity } from "@bac/shared";
import { DEFINITIONS } from "@bac/content";
import { view } from "../game/session";
import {
  cancelClearObstacle,
  targetingClearObstacle,
  toggleClearObstacle,
} from "../input/clearing";
import { $ } from "./dom";
import { keyShortcuts } from "./key-hint";

export function clearObstacleButton(): string {
  return `<button id="clear-obstacle" aria-pressed="false"${keyShortcuts("C")} hidden><span>Clear obstacle</span><kbd>C</kbd></button>`;
}

export function bindClearObstacleButton(): void {
  $("clear-obstacle").addEventListener("click", toggleClearObstacle);
}

export function updateClearObstacleButton(selected: Entity[]): void {
  const button = $<HTMLButtonElement>("clear-obstacle");
  const hasBulldozer = selected.some(
    (e) => e.owner === 0 && DEFINITIONS[e.kind].behavior === "clear",
  );
  if (!hasBulldozer && targetingClearObstacle()) {
    cancelClearObstacle();
    view.message = "Clear obstacle cancelled.";
  }
  const targeting = targetingClearObstacle();
  button.hidden = !hasBulldozer;
  button.setAttribute("aria-pressed", String(targeting));
  button.classList.toggle("active", targeting);
  if (!hasBulldozer) return;
  button.disabled =
    !view.started || view.paused || view.state.outcome !== "playing";
  button.title = view.paused
    ? "Resume the match to clear an obstacle."
    : "Choose a rock obstacle for the Bulldozer to clear (or right-click a rock directly).";
  button.setAttribute("aria-description", button.title);
}
