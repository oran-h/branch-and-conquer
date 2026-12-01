import { cancelPlacement, placingBuilding } from "../input/building";
import { view } from "../game/session";
import { $ } from "./dom";
import type { ProductionGroupId } from "./production-groups";

export type CommandTabId =
  ProductionGroupId | "buildings" | "abilities" | "upgrades";

export function activateProductionTab(
  container: HTMLElement,
  activeToggle: HTMLButtonElement,
): void {
  for (const toggle of container.querySelectorAll<HTMLButtonElement>(
    ".production-group-toggle",
  )) {
    const isTarget = toggle === activeToggle;
    const bodyId = toggle.getAttribute("aria-controls");
    toggle.setAttribute("aria-expanded", String(isTarget));
    if (bodyId) $(bodyId).hidden = !isTarget;
  }
  const activeTab = document.getElementById("production-active-tab");
  const tabLabel = activeToggle
    .querySelector(".production-group-label")
    ?.textContent?.trim();
  if (activeTab && tabLabel) activeTab.textContent = tabLabel;
  // #558: switching away from the Buildings tab hides the active Build button,
  // so cancel armed building placement just as Escape would.
  if (
    placingBuilding() &&
    document.getElementById("production-group-body-buildings")?.hidden
  ) {
    cancelPlacement();
    view.message = "Construction cancelled.";
  }
}

/** Reveal an action's tab without taking focus from battlefield input. */
export function showCommandTab(tab: CommandTabId): void {
  activateProductionTab(
    $("production-grid"),
    $<HTMLButtonElement>(`production-group-toggle-${tab}`),
  );
}
