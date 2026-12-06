import {
  compatibleBattlefields,
  getBattlefieldMeta,
  isFixedBattlefieldMode,
} from "./map-catalog";
import { drawRandomMapPreview } from "./random-map-preview";
import type { GameSetupState } from "./setup-state";

/**
 * Renders the Selected Battlefield Preview card shown on the Main Menu,
 * paired with the prominent Change Map button (or fixed-map status in Naval
 * Warfare) and inline Random Map seed controls.
 */
export function mapPreviewCardMarkup(): string {
  return `<div class="selected-map-panel">
    <div class="setup-label-row">
      <span class="setup-label">Selected battlefield</span>
      <span id="selected-map-feature" class="map-feature-tag">Vantage Points</span>
    </div>
    <div id="selected-map-card" class="selected-map-card" role="group" aria-label="Selected battlefield preview">
      <div class="selected-map-visual">
        <img id="selected-map-image" class="selected-map-media" alt="" />
        <canvas id="selected-map-canvas" class="selected-map-media" width="480" height="270" aria-label="Procedural random battlefield preview" hidden></canvas>
        <div class="selected-map-scrim">
          <div class="selected-map-text">
            <strong id="selected-map-name">Verdant Divide</strong>
            <p id="selected-map-summary">Bridged river valley with flanking roads and hilltop beacons.</p>
          </div>
        </div>
      </div>
    </div>
    <div class="selected-map-footer">
      <button id="change-map" type="button" class="secondary-button change-map-button">
        <span>Change map</span>
        <span id="change-map-count" class="change-map-count">4 battlefields</span>
      </button>
      <div id="fixed-map-notice" class="fixed-map-notice" hidden>
        <span aria-hidden="true">⚓</span>
        <span>Fixed island battlefield for Naval Warfare</span>
      </div>
    </div>
    <div id="battlefield-seed-row" class="battlefield-seed-row" hidden>
      <label for="battlefield-seed">Map seed</label>
      <div class="battlefield-seed-controls">
        <input id="battlefield-seed" type="text" inputmode="numeric" maxlength="10" autocomplete="off" />
        <button id="randomize-seed" type="button" class="text-button" title="Generate a new random map seed">New seed</button>
      </div>
    </div>
  </div>`;
}

/** Synchronizes the Selected Battlefield Preview card with `setup`. */
export function syncMapPreviewCard(
  root: ParentNode,
  setup: GameSetupState,
): void {
  const meta = getBattlefieldMeta(setup.battlefield);
  const img = root.querySelector<HTMLImageElement>("#selected-map-image")!;
  const canvas = root.querySelector<HTMLCanvasElement>("#selected-map-canvas")!;
  const nameEl = root.querySelector<HTMLElement>("#selected-map-name")!;
  const featureEl = root.querySelector<HTMLElement>("#selected-map-feature")!;
  const summaryEl = root.querySelector<HTMLElement>("#selected-map-summary")!;
  const changeBtn = root.querySelector<HTMLButtonElement>("#change-map")!;
  const countEl = root.querySelector<HTMLElement>("#change-map-count")!;
  const fixedNotice = root.querySelector<HTMLElement>("#fixed-map-notice")!;
  const seedRow = root.querySelector<HTMLElement>("#battlefield-seed-row")!;
  const card = root.querySelector<HTMLElement>("#selected-map-card")!;

  nameEl.textContent = meta.name;
  featureEl.textContent = meta.feature;
  summaryEl.textContent = meta.summary;

  if (meta.procedural) {
    img.hidden = true;
    canvas.hidden = false;
    drawRandomMapPreview(canvas, setup.seed);
  } else {
    canvas.hidden = true;
    img.hidden = false;
    if (meta.previewImage && img.src !== meta.previewImage) {
      img.src = meta.previewImage;
    }
    img.alt = `${meta.name} battlefield overview`;
  }

  const fixed = isFixedBattlefieldMode(setup.mode);
  const available = compatibleBattlefields(setup.mode).length;
  changeBtn.hidden = fixed;
  fixedNotice.hidden = !fixed;
  countEl.textContent = `${available} battlefields`;
  card.classList.toggle("clickable", !fixed);
  seedRow.hidden = setup.battlefield !== "random";
}
