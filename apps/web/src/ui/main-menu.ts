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
import { closeDialogsOnEscape, openPausingDialog } from "./settings-dialog";
import { bindAlmanac } from "./almanac";
import {
  bindSightChoice,
  renderSightChoice,
  SIGHT_CHOICE_MARKUP,
} from "./sight-choice";
import {
  bindObjectivesChoice,
  OBJECTIVES_CHOICE_MARKUP,
  renderObjectivesChoice,
} from "./objectives-choice";
import { bindLaboratory } from "./laboratory";
import { startScreenBrand } from "./brand-logo";
import {
  bindSkirmishOpenings,
  chosenOpening,
  skirmishOpenings,
} from "./skirmish-openings";
import { bindSavedGame, refreshContinue } from "./saved-game-ui";
import {
  bindReplayFile,
  replayFileButton,
  replayFileNote,
} from "./replay-file-ui";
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
import { bindRecovery, recoveryDialog, recoveryMenu } from "./recovery-ui";
import { bindCrashDialog, crashDialog } from "./crash-dialog";

let activeSetup: GameSetupState | null = null;
let activeModal: MapModalController | null = null;
let syncMenuUi: (() => void) | null = null;
let startingMatch = false;
let closeAdvancedSetup: (() => void) | null = null;

function headerAction(label: string, control: string): string {
  return `<div class="start-header-action">
      <span class="start-header-action-label">${label}</span>
      ${control}
    </div>`;
}

function menuPopover(
  toggleId: string,
  menuId: string,
  label: string,
  icon: string,
  items: string,
): string {
  return `<div class="start-menu-popover">
      <button id="${toggleId}" type="button" class="icon-button start-header-icon" aria-expanded="false" aria-haspopup="menu" aria-controls="${menuId}" title="${label}" aria-label="${label}">${icon}</button>
      <div id="${menuId}" class="start-menu-popover-panel" role="menu" hidden>
        ${items}
      </div>
    </div>`;
}

function advancedSetupDialogMarkup(): string {
  return `<dialog id="advanced-setup-dialog" class="advanced-setup-dialog" aria-labelledby="advanced-setup-title">
    <div class="section-heading">
      <h2 id="advanced-setup-title">Advanced setup</h2>
      <button id="advanced-setup-close" type="button" class="icon-button" aria-label="Close advanced setup">×</button>
    </div>
    <div class="advanced-setup-body">
      ${skirmishOpenings()}
      ${SIGHT_CHOICE_MARKUP}
      ${OBJECTIVES_CHOICE_MARKUP}
    </div>
    <div class="advanced-setup-footer">
      <button id="advanced-setup-done" type="button" class="primary-button">Done</button>
    </div>
  </dialog>`;
}

/** The title screen shown on load and when returning from a match. */
export function mainMenu(): string {
  return `<div id="start-screen" class="screen-overlay">
    <section class="start-card start-card-wide" aria-labelledby="start-title">
      <header class="start-header">
        <div class="start-brand-row">
          ${startScreenBrand()}
          <div class="start-header-actions" aria-label="Menu utilities">
            ${headerAction(
              "Settings",
              `<button id="menu-settings" type="button" class="icon-button start-header-icon" title="Settings" aria-label="Settings">⚙</button>`,
            )}
            ${headerAction(
              "Help",
              menuPopover(
                "menu-help-toggle",
                "menu-help-menu",
                "Help",
                "?",
                `<button id="menu-help" type="button" class="start-menu-item" role="menuitem">How to play</button>
        <button id="start-tutorial" type="button" class="start-menu-item learn-button" role="menuitem" disabled>Learn to play</button>`,
              ),
            )}
            ${headerAction(
              "Tools",
              menuPopover(
                "menu-tools-toggle",
                "menu-tools-menu",
                "Tools",
                "⋯",
                `<button id="start-laboratory" type="button" class="start-menu-item" role="menuitem" disabled title="Compare two small squads under the real combat rules.">Combat laboratory</button>
        ${replayFileButton("start-menu-item")}
        <button id="menu-almanac" type="button" class="start-menu-item" role="menuitem">Almanac</button>`,
              ),
            )}
            ${headerAction(
              "Full screen",
              fullscreenButton(
                "menu-fullscreen",
                "icon-button start-header-icon",
                {
                  icon: true,
                },
              ),
            )}
          </div>
        </div>
        <div class="start-heading-row">
          <h2 id="start-title">Take the field.</h2>
        </div>
      </header>
      <nav class="start-menu-body" aria-label="Main menu">
        <div class="start-columns">
          <div class="start-battlefield-col">
            ${mapPreviewCardMarkup()}
          </div>
          <div class="start-setup-col">
            <div class="start-notices">
              ${recoveryMenu()}
              <div id="continue-banner" class="continue-banner" hidden>
                <div class="continue-actions">
                  <button id="continue-game" type="button" class="secondary-button continue-button" hidden>
                    <span class="continue-title">Continue saved match</span>
                    <small id="continue-summary"></small>
                  </button>
                  <button id="manage-saves" type="button" class="secondary-button manage-saves-button" hidden>Manage saves</button>
                </div>
                <p id="continue-note" class="continue-note" role="status" aria-live="polite"></p>
              </div>
            </div>
            ${modeSelectorMarkup("skirmish")}
            <div id="difficulty-section" class="setup-section">
              <div class="setup-label-row">
                <span id="difficulty-group-label" class="setup-label">Difficulty</span>
                <div class="setting-choices" role="group" aria-labelledby="difficulty-group-label">
                  <button id="sandbox-start-off" type="button" class="difficulty-choice" data-sandbox-start="off" aria-pressed="false" hidden>Off</button>
                  <button id="sandbox-start-passive" type="button" class="difficulty-choice" data-sandbox-start="passive" aria-pressed="false" hidden>Passive</button>
                  <button id="difficulty-easy" type="button" class="difficulty-choice" data-difficulty="easy" aria-pressed="false">Easy</button>
                  <button id="difficulty-normal" type="button" class="difficulty-choice" data-difficulty="normal" aria-pressed="true">Normal</button>
                  <button id="difficulty-hard" type="button" class="difficulty-choice" data-difficulty="hard" aria-pressed="false">Hard</button>
                </div>
              </div>
              <p id="difficulty-hint" class="setup-hint"></p>
            </div>
            <button id="open-advanced-setup" type="button" class="secondary-button open-advanced-setup">
              Advanced setup
              <span class="open-advanced-hint">Openings · Fog of war · Objectives</span>
            </button>
            <div class="start-cta-block">
              <p id="setup-summary" class="setup-summary" aria-live="polite"></p>
              <button id="start" type="button" class="primary-button" aria-describedby="setup-summary" disabled>
                <span id="start-label">Start skirmish</span>
                <span class="primary-arrow" aria-hidden="true">↗</span>
              </button>
            </div>
          </div>
        </div>
        ${replayFileNote()}
      </nav>
    </section>
  </div>
  ${advancedSetupDialogMarkup()}
  ${mapSelectModalMarkup()}
  ${recoveryDialog()}
  ${crashDialog()}`;
}

export function leaveMatchConfirmationDialog(): string {
  return `<dialog id="leave-match-dialog" aria-labelledby="leave-match-title" aria-describedby="leave-match-note">
    <div class="section-heading"><h2 id="leave-match-title">Leave this match?</h2></div>
    <p id="leave-match-note">Leaving now will discard your progress in this match.</p>
    <form method="dialog">
      <button class="secondary-button" id="leave-match-cancel" autofocus>Cancel</button>
      <button class="primary-button" id="leave-match-confirm" type="button">Leave match</button>
    </form>
  </dialog>`;
}

/** Returns the currently selected land battlefield for post-tutorial skirmish launch. */
export function selectedMenuBattlefield(): BattlefieldId {
  if (!activeSetup) return DEFAULT_BATTLEFIELD;
  return activeSetup.battlefield === NAVAL_BATTLEFIELD
    ? activeSetup.lastLandBattlefield
    : activeSetup.battlefield;
}

function bindMenuPopovers(): void {
  const popovers = [
    {
      toggle: $<HTMLButtonElement>("menu-help-toggle"),
      panel: $("menu-help-menu"),
    },
    {
      toggle: $<HTMLButtonElement>("menu-tools-toggle"),
      panel: $("menu-tools-menu"),
    },
  ];

  const closeAll = (except?: HTMLElement, restoreFocus = false) => {
    let restore: HTMLButtonElement | undefined;
    for (const { toggle, panel } of popovers) {
      if (except && panel === except) continue;
      if (
        restoreFocus &&
        !panel.hidden &&
        document.activeElement instanceof Node &&
        (panel.contains(document.activeElement) ||
          document.activeElement === toggle)
      )
        restore = toggle;
      panel.hidden = true;
      toggle.setAttribute("aria-expanded", "false");
    }
    if (restore && !restore.hidden) restore.focus();
  };

  for (const { toggle, panel } of popovers) {
    toggle.addEventListener("click", (event) => {
      event.stopPropagation();
      const open = panel.hidden;
      closeAll(undefined, true);
      if (open) {
        panel.hidden = false;
        toggle.setAttribute("aria-expanded", "true");
      }
    });
    panel.addEventListener("click", () => {
      // Choosing a tool closes the menu; dialogs keep their own focus return.
      closeAll(undefined, true);
    });
  }

  document.addEventListener("click", () => closeAll(undefined, true));
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") closeAll(undefined, true);
  });
}

function bindAdvancedSetupDialog(): () => void {
  const dialog = $<HTMLDialogElement>("advanced-setup-dialog");
  const openButton = $<HTMLButtonElement>("open-advanced-setup");
  const closeButton = $<HTMLButtonElement>("advanced-setup-close");
  const doneButton = $<HTMLButtonElement>("advanced-setup-done");
  let returnFocus: HTMLElement | null = null;

  const restoreFocus = () => {
    const target = returnFocus;
    returnFocus = null;
    if (target && !target.hidden && !target.hasAttribute("disabled")) {
      target.focus();
    }
  };

  const close = () => {
    if (!dialog.open) return;
    dialog.close();
  };

  const open = () => {
    if (dialog.open) return;
    returnFocus = openButton;
    dialog.showModal();
    doneButton.focus();
  };

  openButton.addEventListener("click", open);
  closeButton.addEventListener("click", close);
  doneButton.addEventListener("click", close);
  dialog.addEventListener("close", restoreFocus);
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) close();
  });
  dialog.addEventListener("keydown", (event) => {
    // Keep Phaser battlefield shortcuts out of the modal; Escape still closes.
    if (event.key !== "Escape") event.stopPropagation();
  });
  closeDialogsOnEscape(["advanced-setup-dialog"]);
  return close;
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
  bindSkirmishOpenings();
  bindSightChoice(battle);
  bindObjectivesChoice(battle, () => syncMenuUi?.());
  bindMenuPopovers();
  closeAdvancedSetup = bindAdvancedSetupDialog();
  const difficultyButtons = document.querySelectorAll<HTMLButtonElement>(
    "button[data-difficulty]",
  );
  const mapDialog = $<HTMLDialogElement>("map-select-dialog");

  const initialSeed = mapSeedFromUrl() ?? generateRandomMapSeed();
  const sandboxStartButtons = document.querySelectorAll<HTMLButtonElement>(
    "button[data-sandbox-start]",
  );
  const setup = new GameSetupState(view.state.difficulty, initialSeed);
  activeSetup = setup;
  seedInput.value = String(setup.seed);

  let battleReady = false;
  startingMatch = false;

  const syncAll = () => {
    syncModeSelector(menu, setup.mode);
    syncMapPreviewCard(menu, setup);

    const diffActive = setup.difficultyApplies();
    const sandbox = setup.mode === "sandbox";
    difficultySection.classList.toggle("difficulty-locked", !diffActive);
    $("difficulty-group-label").textContent = sandbox
      ? "Opponent"
      : "Difficulty";
    for (const button of difficultyButtons) {
      button.disabled = !diffActive;
      button.setAttribute(
        "aria-pressed",
        String(
          sandbox
            ? button.dataset.difficulty === setup.sandboxOpponent
            : button.dataset.difficulty === setup.difficulty,
        ),
      );
    }
    for (const button of sandboxStartButtons) {
      button.hidden = !sandbox;
      button.setAttribute(
        "aria-pressed",
        String(button.dataset.sandboxStart === setup.sandboxOpponent),
      );
    }
    $("skirmish-openings").hidden = !setup.openingApplies();
    $("sight-section").hidden = !setup.sightApplies();
    difficultyHint.textContent = setup.difficultyDescription();
    renderSightChoice(battle);
    renderObjectivesChoice(battle, setup.battlefield, setup.mode);
    setupSummary.textContent = setup.summaryText();
    startLabel.textContent = startingMatch
      ? "Preparing battlefield…"
      : setup.startButtonLabel();
    startButton.disabled = !battleReady || startingMatch;

    $("continue-banner").hidden =
      $("continue-game").hidden && $("manage-saves").hidden;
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
    closeAdvancedSetup?.();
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
        if (setup.mode === "sandbox") setup.setSandboxOpponent(choice);
        syncAll();
      }
    });
  }
  for (const button of sandboxStartButtons) {
    button.addEventListener("click", () => {
      const choice = button.dataset.sandboxStart;
      if (choice === "off" || choice === "passive") {
        setup.setSandboxOpponent(choice);
        syncAll();
      }
    });
  }

  startButton.addEventListener("click", () => {
    if (!battleReady || startingMatch) return;
    startingMatch = true;
    syncAll();
    closeAdvancedSetup?.();
    modal.close();
    menu.hidden = true;
    if (setup.mode === "sandbox")
      battle.setSandboxOpponent(setup.sandboxOpponent);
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
    $<HTMLButtonElement>("start-laboratory").disabled = false;
    syncAll();
  });

  $("start-tutorial").addEventListener("click", () => {
    if (!battleReady || startingMatch) return;
    startingMatch = true;
    closeAdvancedSetup?.();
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
  const pauseMenuButton = $("pause-menu");
  const leaveDialog = $<HTMLDialogElement>("leave-match-dialog");
  closeDialogsOnEscape(["leave-match-dialog"]);
  $("leave-match-cancel").addEventListener("click", (event) => {
    event.preventDefault();
    leaveDialog.close("cancel");
    pauseMenuButton.focus();
  });
  $("leave-match-confirm").addEventListener("click", () => {
    leaveDialog.close("confirm");
    toMenu();
  });
  pauseMenuButton.addEventListener("click", () => {
    if (
      view.started &&
      view.paused &&
      view.state.outcome === "playing" &&
      !view.replay
    ) {
      if (!leaveDialog.open) leaveDialog.showModal();
      return;
    }
    toMenu();
  });
  $("result-menu").addEventListener("click", toMenu);
  bindSavedGame(battle, toMenu);
  const recovery = bindRecovery(battle);
  bindCrashDialog({ recovery, returnToMenu: () => returnToMenu(battle) });
  bindReplayFile(battle);
  syncAll();
}

/** Discards the current match and shows the title screen again. */
export function returnToMenu(battle: BattleScene): void {
  $("result-screen").hidden = true;
  closeAdvancedSetup?.();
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
