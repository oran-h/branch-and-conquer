import { DEFAULT_BATTLEFIELD, NAVAL_BATTLEFIELD } from "@bac/content";
import { isDifficulty, type BattlefieldId, type GameMode } from "@bac/shared";
import type { BattleScene } from "../game/BattleScene";
import {
  generateRandomMapSeed,
  mapSeedFromUrl,
  parseMapSeed,
} from "../game/map-seed";
import { view } from "../game/session";
import { $ } from "./dom";
import { bindFullscreen, fullscreenButton } from "./fullscreen";
import { openPausingDialog } from "./settings-dialog";
import { bindAlmanac } from "./almanac";
import { bindLaboratory } from "./laboratory";
import { startScreenBrand } from "./brand-logo";
import { skirmishOpenings, chosenOpening } from "./skirmish-openings";
import { bindSavedGame, refreshContinue } from "./saved-game-ui";
import { mapPreviewCardMarkup, syncMapPreviewCard } from "./map-preview-card";
import {
  bindMapSelectModal,
  mapSelectModalMarkup,
  type MapModalController,
} from "./map-select-modal";
import {
  bindModeSelector,
  modeSelectorMarkup,
  syncModeSelector,
} from "./mode-selector";
import { GameSetupState } from "./setup-state";

let activeSetup: GameSetupState | null = null;
let activeModal: MapModalController | null = null;
let syncMenuUi: (() => void) | null = null;
let startingMatch = false;

/** Returns the currently selected land battlefield for post-tutorial skirmish launch. */
export function selectedMenuBattlefield(): BattlefieldId {
  if (!activeSetup) return DEFAULT_BATTLEFIELD;
  return activeSetup.battlefield === NAVAL_BATTLEFIELD
    ? activeSetup.lastLandBattlefield
    : activeSetup.battlefield;
}

/** The title screen shown on load and when returning from a match. */
export function mainMenu(): string {
  return `<div id="start-screen" class="screen-overlay">
    <section class="start-card start-card-wide" aria-labelledby="start-title">
      <header class="start-header">
        ${startScreenBrand()}
        <div class="start-heading-row">
          <h2 id="start-title">Take the field.</h2>
          <p class="start-intro">Choose your mode, battlefield, and difficulty — then take command.</p>
        </div>
      </header>
      <nav class="start-menu-body" aria-label="Main menu">
        <div class="start-columns">
          <div class="start-battlefield-col">
            ${mapPreviewCardMarkup()}
            ${skirmishOpenings()}
          </div>
          <div class="start-setup-col">
            <div id="continue-banner" class="continue-banner" hidden>
              <button id="continue-game" type="button" class="secondary-button continue-button" hidden>
                <span class="continue-title">Continue saved match</span>
                <small id="continue-summary"></small>
              </button>
              <p id="continue-note" class="continue-note" role="status" aria-live="polite"></p>
            </div>
            ${modeSelectorMarkup("skirmish")}
            <div id="difficulty-section" class="setup-section">
              <div class="setup-label-row">
                <span id="difficulty-group-label" class="setup-label">Difficulty</span>
                <div class="setting-choices" role="group" aria-labelledby="difficulty-group-label">
                  <button id="difficulty-normal" type="button" class="difficulty-choice" data-difficulty="normal" aria-pressed="true">Normal</button>
                  <button id="difficulty-hard" type="button" class="difficulty-choice" data-difficulty="hard" aria-pressed="false">Hard</button>
                </div>
              </div>
              <p id="difficulty-hint" class="setup-hint"></p>
            </div>
            <div class="start-cta-block">
              <p id="setup-summary" class="setup-summary" aria-live="polite"></p>
              <button id="start" type="button" class="primary-button" disabled>
                <span id="start-label">Start skirmish</span>
                <span class="primary-arrow" aria-hidden="true">↗</span>
              </button>
            </div>
          </div>
        </div>
        <div class="menu-utility-bar">
          <div class="menu-utility-actions">
            <button id="start-laboratory" type="button" class="secondary-button" disabled title="Compare two small squads under the real combat rules.">Combat laboratory</button>
            <button id="start-tutorial" type="button" class="secondary-button learn-button" disabled>Learn to play</button>
          </div>
          <div class="menu-utility-actions">
            <button id="menu-settings" type="button" class="secondary-button">Settings</button>
            <button id="menu-help" type="button" class="secondary-button">How to play</button>
            <button id="menu-almanac" type="button" class="secondary-button">Almanac</button>
            ${fullscreenButton("menu-fullscreen", "secondary-button")}
          </div>
        </div>
      </nav>
    </section>
  </div>
  ${mapSelectModalMarkup()}`;
}

export function bindMainMenu(battle: BattleScene): void {
  const menu = $("start-screen");
  const startButton = $<HTMLButtonElement>("start");
  const startLabel = $("start-label");
  const setupSummary = $("setup-summary");
  const seedInput = $<HTMLInputElement>("battlefield-seed");
  const randomizeSeed = $<HTMLButtonElement>("randomize-seed");
  const changeMapButton = $<HTMLButtonElement>("change-map");
  const selectedMapCard = $("selected-map-card");
  const difficultySection = $("difficulty-section");
  const difficultyHint = $("difficulty-hint");
  document
    .querySelector(".skirmish-openings")!
    .addEventListener("keydown", (event) => event.stopPropagation());
  const difficultyButtons = document.querySelectorAll<HTMLButtonElement>(
    "button[data-difficulty]",
  );
  const mapDialog = $<HTMLDialogElement>("map-select-dialog");

  const initialSeed = mapSeedFromUrl() ?? generateRandomMapSeed();
  const setup = new GameSetupState(view.state.difficulty, initialSeed);
  activeSetup = setup;
  seedInput.value = String(setup.seed);

  let battleReady = false;
  startingMatch = false;

  const syncAll = () => {
    syncModeSelector(menu, setup.mode);
    syncMapPreviewCard(menu, setup);

    const diffActive = setup.difficultyApplies();
    difficultySection.classList.toggle("difficulty-locked", !diffActive);
    for (const button of difficultyButtons) {
      button.disabled = !diffActive;
      button.setAttribute(
        "aria-pressed",
        String(button.dataset.difficulty === setup.difficulty),
      );
    }
    difficultyHint.textContent = setup.difficultyDescription();
    setupSummary.textContent = setup.summaryText();
    startLabel.textContent = startingMatch
      ? "Preparing battlefield…"
      : setup.startButtonLabel();
    startButton.disabled = !battleReady || startingMatch;

    const continueBtn = $<HTMLButtonElement>("continue-game");
    $("continue-banner").hidden = continueBtn.hidden;
  };
  syncMenuUi = syncAll;

  const modal = bindMapSelectModal(mapDialog, (battlefield: BattlefieldId) => {
    if (setup.selectBattlefield(battlefield)) {
      if (battlefield === "random" && parseMapSeed(seedInput.value) === null) {
        setup.setSeed(mapSeedFromUrl() ?? generateRandomMapSeed());
        seedInput.value = String(setup.seed);
      }
      syncAll();
    }
  });
  activeModal = modal;

  const openMapModal = () => {
    if (setup.isFixedMap()) return;
    modal.open(setup, changeMapButton);
  };

  changeMapButton.addEventListener("click", openMapModal);
  selectedMapCard.addEventListener("click", openMapModal);

  bindModeSelector(menu, (mode: GameMode) => {
    setup.selectMode(mode);
    syncAll();
  });

  // Keep native keyboard navigation in seed input out of battlefield controls.
  seedInput.addEventListener("keydown", (event) => event.stopPropagation());
  seedInput.addEventListener("input", () => {
    const parsed = parseMapSeed(seedInput.value);
    if (parsed !== null) {
      setup.setSeed(parsed);
      syncAll();
    }
  });
  randomizeSeed.addEventListener("click", () => {
    const next = generateRandomMapSeed();
    setup.setSeed(next);
    seedInput.value = String(next);
    syncAll();
  });

  for (const button of difficultyButtons) {
    button.addEventListener("click", () => {
      if (!setup.difficultyApplies()) return;
      const choice = button.dataset.difficulty;
      if (isDifficulty(choice)) {
        battle.setDifficulty(choice);
        setup.setDifficulty(view.state.difficulty);
        syncAll();
      }
    });
  }

  startButton.addEventListener("click", () => {
    if (!battleReady || startingMatch) return;
    startingMatch = true;
    syncAll();
    modal.close();
    menu.hidden = true;
    if (setup.battlefield === "random") {
      const seed = parseMapSeed(seedInput.value) ?? setup.seed;
      setup.setSeed(seed);
      seedInput.value = String(seed);
      battle.start(
        "random",
        setup.mode,
        seed,
        setup.mode === "skirmish" ? chosenOpening() : "standard",
      );
    } else {
      battle.start(
        setup.battlefield,
        setup.mode,
        undefined,
        setup.mode === "skirmish" ? chosenOpening() : "standard",
      );
    }
  });

  void battle.ready.then(() => {
    battleReady = true;
    $<HTMLButtonElement>("start-tutorial").disabled = false;
    syncAll();
  });

  $("start-tutorial").addEventListener("click", () => {
    if (!battleReady || startingMatch) return;
    startingMatch = true;
    modal.close();
    menu.hidden = true;
    battle.startTutorial();
  });

  bindFullscreen();
  $("menu-settings").addEventListener("click", () =>
    openPausingDialog("settings-dialog"),
  );
  bindAlmanac(battle);
  bindLaboratory(battle);
  const pauseSettings = $("pause-settings");
  pauseSettings.addEventListener("click", () =>
    openPausingDialog("settings-dialog", pauseSettings),
  );
  const toMenu = () => returnToMenu(battle);
  $("pause-menu").addEventListener("click", toMenu);
  $("result-menu").addEventListener("click", toMenu);
  bindSavedGame(battle, toMenu);
  syncAll();
}

/** Discards the current match and shows the title screen again. */
export function returnToMenu(battle: BattleScene): void {
  $("result-screen").hidden = true;
  activeModal?.close();
  battle.returnToMenu();
  startingMatch = false;
  if (activeSetup) {
    activeSetup.setDifficulty(view.state.difficulty);
  }
  $("start-screen").hidden = false;
  refreshContinue();
  syncMenuUi?.();
  $("start").focus();
}
