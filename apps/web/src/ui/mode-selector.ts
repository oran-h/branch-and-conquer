import type { GameMode } from "@bac/shared";
import { GAME_MODES, getModeMeta } from "./setup-state";

/** Renders the 3 compact tactical Game Mode selection cards. */
export function modeSelectorMarkup(active: GameMode = "skirmish"): string {
  const cards = GAME_MODES.map((mode) => {
    const selected = mode.id === active;
    return `<button id="mode-${mode.id}" type="button" class="mode-card" role="radio" data-mode="${mode.id}" aria-label="${mode.name}" aria-checked="${selected}" tabindex="${selected ? "0" : "-1"}"><span class="mode-card-top"><span class="mode-icon" aria-hidden="true">${mode.icon}</span><strong class="mode-name">${mode.shortName}</strong><span class="mode-check" aria-hidden="true">✓</span></span></button>`;
  }).join("");
  return `<div class="setup-section">
    <div class="setup-label-row"><span id="mode-group-label" class="setup-label">Game mode</span></div>
    <div id="mode-selector" class="mode-grid" role="radiogroup" aria-labelledby="mode-group-label">${cards}</div>
    <p id="mode-summary" class="setup-hint">${getModeMeta(active).summary}</p>
  </div>`;
}

/** Updates active state, roving tabindex, and mode summary description. */
export function syncModeSelector(root: ParentNode, active: GameMode): void {
  const buttons = root.querySelectorAll<HTMLButtonElement>("button[data-mode]");
  for (const button of buttons) {
    const isSelected = button.dataset.mode === active;
    button.setAttribute("aria-checked", String(isSelected));
    button.tabIndex = isSelected ? 0 : -1;
  }
  const summary = root.querySelector<HTMLElement>("#mode-summary");
  if (summary) summary.textContent = getModeMeta(active).summary;
}

/** Binds click and arrow-key radio navigation for Game Mode cards. */
export function bindModeSelector(
  root: ParentNode,
  onSelect: (mode: GameMode) => void,
): void {
  const buttons = Array.from(
    root.querySelectorAll<HTMLButtonElement>("button[data-mode]"),
  );
  for (let i = 0; i < buttons.length; i++) {
    const button = buttons[i]!;
    button.addEventListener("click", () => {
      const mode = button.dataset.mode as GameMode | undefined;
      if (mode) onSelect(mode);
    });
    button.addEventListener("keydown", (event) => {
      if (
        event.key === "ArrowRight" ||
        event.key === "ArrowDown" ||
        event.key === "ArrowLeft" ||
        event.key === "ArrowUp"
      ) {
        event.preventDefault();
        event.stopPropagation();
        const dir =
          event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : -1;
        const next = buttons[(i + dir + buttons.length) % buttons.length]!;
        const mode = next.dataset.mode as GameMode | undefined;
        if (mode) onSelect(mode);
        next.focus();
      }
    });
  }
}
