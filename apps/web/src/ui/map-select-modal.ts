import type { BattlefieldId, GameMode } from "@bac/shared";
import { compatibleBattlefields, type BattlefieldMeta } from "./map-catalog";
import { drawRandomMapPreview } from "./random-map-preview";
import { getModeMeta, type GameSetupState } from "./setup-state";

/**
 * Renders the dedicated Map Selection modal dialog shell. Uses the native
 * `<dialog>` element (matching Settings, Almanac, and Field Manual in PR #444)
 * for built-in modal focus trapping and Escape dismissal.
 */
export function mapSelectModalMarkup(): string {
  return `<dialog id="map-select-dialog" class="map-select-dialog" aria-labelledby="map-select-title">
    <div class="section-heading map-modal-header">
      <div>
        <h2 id="map-select-title">Select battlefield</h2>
        <p id="map-select-subtitle" class="map-modal-subtitle"></p>
      </div>
      <button id="map-select-close" type="button" class="icon-button" aria-label="Close map selection">×</button>
    </div>
    <div id="map-select-grid" class="map-modal-grid" role="radiogroup" aria-labelledby="map-select-title"></div>
    <div class="map-modal-footer">
      <span class="map-modal-hint">Select a battlefield to apply immediately · Esc cancels</span>
      <button id="map-select-cancel" type="button" class="secondary-button map-modal-cancel">Cancel</button>
    </div>
  </dialog>`;
}

function renderBattlefieldCard(
  entry: BattlefieldMeta,
  selected: boolean,
): string {
  const media = entry.procedural
    ? `<canvas class="map-card-media" data-random-preview="true" width="320" height="180" aria-hidden="true"></canvas>`
    : `<img class="map-card-media" src="${entry.previewImage ?? ""}" alt="" loading="eager" />`;
  return `<button type="button" class="map-choice-card" role="radio" data-battlefield="${entry.id}" aria-checked="${selected}" tabindex="${selected ? "0" : "-1"}">
    <div class="map-card-visual">
      ${media}
      <span class="map-card-feature">${entry.feature}</span>
      <span class="map-card-selected" aria-hidden="true">✓ Selected</span>
    </div>
    <div class="map-card-body">
      <strong class="map-card-name">${entry.name}</strong>
      <p class="map-card-summary">${entry.summary}</p>
    </div>
  </button>`;
}

export interface MapModalController {
  open(setup: GameSetupState, returnFocusTo?: HTMLElement | null): void;
  close(): void;
}

/**
 * Binds the Map Selection modal: renders only mode-compatible battlefields,
 * applies selection immediately without an extra confirmation step, supports
 * keyboard arrow navigation, stops key propagation to Phaser, and restores
 * focus to the triggering Change Map button when closed.
 */
export function bindMapSelectModal(
  dialog: HTMLDialogElement,
  onSelect: (battlefield: BattlefieldId) => void,
): MapModalController {
  const subtitle = dialog.querySelector<HTMLElement>("#map-select-subtitle")!;
  const grid = dialog.querySelector<HTMLElement>("#map-select-grid")!;
  const closeBtn =
    dialog.querySelector<HTMLButtonElement>("#map-select-close")!;
  const cancelBtn =
    dialog.querySelector<HTMLButtonElement>("#map-select-cancel")!;

  let returnFocus: HTMLElement | null = null;

  const restoreFocus = () => {
    const target = returnFocus;
    returnFocus = null;
    if (target && !target.hidden && !target.hasAttribute("disabled")) {
      target.focus();
    }
  };

  const close = () => {
    if (dialog.open) dialog.close();
  };

  dialog.addEventListener("close", restoreFocus);
  closeBtn.addEventListener("click", close);
  cancelBtn.addEventListener("click", close);

  // Clicking the modal backdrop closes without changing the selected map.
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) close();
  });

  // Prevent Phaser's window keyboard listeners from reacting while modal is open.
  dialog.addEventListener("keydown", (event) => event.stopPropagation());
  dialog.addEventListener("keyup", (event) => {
    if (event.code === "Space") event.stopPropagation();
  });

  const renderCards = (
    mode: GameMode,
    activeId: BattlefieldId,
    seed: number,
  ) => {
    const maps = compatibleBattlefields(mode);
    subtitle.textContent = `${getModeMeta(mode).name} · ${maps.length} compatible ${maps.length === 1 ? "battlefield" : "battlefields"}`;
    grid.innerHTML = maps
      .map((entry) => renderBattlefieldCard(entry, entry.id === activeId))
      .join("");

    const randomCanvas = grid.querySelector<HTMLCanvasElement>(
      'canvas[data-random-preview="true"]',
    );
    if (randomCanvas) drawRandomMapPreview(randomCanvas, seed);

    const cards = Array.from(
      grid.querySelectorAll<HTMLButtonElement>("button[data-battlefield]"),
    );
    for (let i = 0; i < cards.length; i++) {
      const card = cards[i]!;
      card.addEventListener("click", () => {
        const id = card.dataset.battlefield as BattlefieldId | undefined;
        if (!id) return;
        onSelect(id);
        close();
      });
      card.addEventListener("keydown", (event) => {
        if (
          event.key === "ArrowRight" ||
          event.key === "ArrowDown" ||
          event.key === "ArrowLeft" ||
          event.key === "ArrowUp"
        ) {
          event.preventDefault();
          const dir =
            event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : -1;
          const next = cards[(i + dir + cards.length) % cards.length]!;
          for (const c of cards) c.tabIndex = c === next ? 0 : -1;
          next.focus();
        }
      });
    }
  };

  return {
    open(setup, trigger) {
      returnFocus = trigger ?? null;
      renderCards(setup.mode, setup.battlefield, setup.seed);
      if (!dialog.open) dialog.showModal();
      const selectedCard =
        grid.querySelector<HTMLButtonElement>('button[aria-checked="true"]') ??
        grid.querySelector<HTMLButtonElement>("button[data-battlefield]");
      selectedCard?.focus();
    },
    close,
  };
}
