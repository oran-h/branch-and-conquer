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
  delete container.dataset.collapsed;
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

/** The visible production tab whose body is currently expanded, if any. */
export function activeProductionToggle(
  container: HTMLElement,
): HTMLButtonElement | null {
  return container.querySelector<HTMLButtonElement>(
    '.production-group:not([hidden]) > .production-group-toggle[aria-expanded="true"]',
  );
}

/**
 * Collapses every tab body, leaving only the tab strip, and returns the tab
 * that was open so a caller can restore it later.
 */
export function collapseProductionTabs(
  container: HTMLElement,
): HTMLButtonElement | null {
  const previous = activeProductionToggle(container);
  // CSS drops the grid's one-row-of-tiles floor while no body is showing.
  container.dataset.collapsed = "true";
  for (const toggle of container.querySelectorAll<HTMLButtonElement>(
    ".production-group-toggle",
  )) {
    toggle.setAttribute("aria-expanded", "false");
    const bodyId = toggle.getAttribute("aria-controls");
    if (bodyId) $(bodyId).hidden = true;
  }
  // Same rule as switching tabs: a hidden Buildings tab drops armed placement.
  if (placingBuilding()) {
    cancelPlacement();
    view.message = "Construction cancelled.";
  }
  return previous;
}

/** Reveal an action's tab without taking focus from battlefield input. */
export function showCommandTab(tab: CommandTabId): void {
  activateProductionTab(
    $("production-grid"),
    $<HTMLButtonElement>(`production-group-toggle-${tab}`),
  );
}
