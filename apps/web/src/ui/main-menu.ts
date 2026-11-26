import {
  BATTLEFIELDS,
  NAVAL_BATTLEFIELD,
  DEFAULT_BATTLEFIELD,
  isBattlefieldId,
} from "@bac/content";
import {
  isDifficulty,
  type BattlefieldId,
  type Difficulty,
  type GameMode,
} from "@bac/shared";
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
import { startScreenBrand } from "./brand-logo";
import { skirmishOpenings, chosenOpening } from "./skirmish-openings";
import { productionBriefing } from "./unit-roster";
import { bindSavedGame, refreshContinue } from "./saved-game-ui";

/** The title screen shown on load and when returning from a match. */
export function mainMenu(): string {
  const options = Object.entries(BATTLEFIELDS)
    .filter(([id]) => id !== NAVAL_BATTLEFIELD)
    .map(
      ([id, { name }]) =>
        `<option value="${id}"${id === DEFAULT_BATTLEFIELD ? " selected" : ""}>${name}</option>`,
    )
    .join("");
  return `<div id="start-screen" class="screen-overlay">
    <section class="start-card start-card-wide" aria-labelledby="start-title">
      <header class="start-header">
        ${startScreenBrand()}
        <div class="start-heading-row">
          <h2 id="start-title">Take the field.</h2>
          <p class="start-intro">A small base. A growing army. One enemy headquarters standing in your way.</p>
        </div>
      </header>
      <div class="start-columns">
        <div class="start-briefing-col">
          <div class="briefing"><p><span>01</span> Harvest crystals to fund your army.</p><p><span>02</span> ${productionBriefing()}</p><p><span>03</span> Advance together. Destroy red command.</p></div>
          <div class="start-setup">
            <div class="menu-difficulty" role="group" aria-label="Difficulty"><span>Difficulty</span><div class="setting-choices"><button id="difficulty-normal" type="button" class="difficulty-choice" data-difficulty="normal" aria-pressed="true">Normal</button><button id="difficulty-hard" type="button" class="difficulty-choice" data-difficulty="hard" aria-pressed="false">Hard</button></div></div>
            <label class="battlefield-choice" for="battlefield-choice">Battlefield<select id="battlefield-choice">${options}</select></label>
            <div id="battlefield-seed-row" class="battlefield-seed-row" hidden><label for="battlefield-seed">Map seed</label><div class="battlefield-seed-controls"><input id="battlefield-seed" type="text" inputmode="numeric" maxlength="10" autocomplete="off" /><button id="randomize-seed" type="button" class="text-button" title="Generate a new random map seed">New seed</button></div></div>
            ${skirmishOpenings()}
          </div>
        </div>
        <nav class="menu-actions" aria-label="Main menu">
          <button id="continue-game" class="secondary-button" hidden>Continue saved match<small id="continue-summary"></small></button><p id="continue-note" class="continue-note" role="status" aria-live="polite"></p>
          <button id="start" class="primary-button" disabled>Start skirmish <span>↗</span></button>
          <button id="start-survival" class="secondary-button" disabled title="Hold your base against three scheduled enemy waves.">Survival · 3 waves</button>
          <button id="start-naval" class="secondary-button naval-entry" disabled><span><strong>Naval Warfare</strong><small>Tidal Reach · island battlefield · Gunboat fleets</small></span><span aria-hidden="true">⚓</span></button>
          <button id="start-tutorial" class="secondary-button tutorial-button" disabled>New here? Play the tutorial</button>
          <div class="menu-secondary"><button id="menu-settings" class="secondary-button">Settings</button><button id="menu-help" class="secondary-button">How to play</button><button id="menu-almanac" class="secondary-button">Almanac</button>${fullscreenButton("menu-fullscreen", "secondary-button")}</div>
        </nav>
      </div>
      <p class="start-footnote">Three modes · Normal or Hard opponent</p>
    </section>
  </div>`;
}

export function bindMainMenu(battle: BattleScene): void {
  const menu = $("start-screen");
  const battlefield = $<HTMLSelectElement>("battlefield-choice");
  const seedRow = $("battlefield-seed-row");
  const seedInput = $<HTMLInputElement>("battlefield-seed");
  const randomizeSeed = $<HTMLButtonElement>("randomize-seed");
  const chosenBattlefield = (): BattlefieldId =>
    isBattlefieldId(battlefield.value) &&
    battlefield.value !== NAVAL_BATTLEFIELD
      ? battlefield.value
      : DEFAULT_BATTLEFIELD;
  const syncSeedRow = () => {
    const isRandom = battlefield.value === "random";
    seedRow.hidden = !isRandom;
    if (isRandom && parseMapSeed(seedInput.value) === null) {
      seedInput.value = String(mapSeedFromUrl() ?? generateRandomMapSeed());
    }
  };
  const launch = (mode: GameMode) => {
    menu.hidden = true;
    const selected = chosenBattlefield();
    if (selected === "random") {
      const seed = parseMapSeed(seedInput.value) ?? generateRandomMapSeed();
      seedInput.value = String(seed);
      battle.start(
        "random",
        mode,
        seed,
        mode === "skirmish" ? chosenOpening() : "standard",
      );
    } else {
      battle.start(
        selected,
        mode,
        undefined,
        mode === "skirmish" ? chosenOpening() : "standard",
      );
    }
  };
  // Keep native keyboard navigation out of the battlefield controls.
  battlefield.addEventListener("keydown", (event) => event.stopPropagation());
  seedInput.addEventListener("keydown", (event) => event.stopPropagation());
  document
    .querySelector(".skirmish-openings")!
    .addEventListener("keydown", (event) => event.stopPropagation());
  battlefield.addEventListener("change", syncSeedRow);
  randomizeSeed.addEventListener("click", () => {
    seedInput.value = String(generateRandomMapSeed());
  });
  syncSeedRow();
  bindFullscreen();
  const difficultyButtons = document.querySelectorAll<HTMLButtonElement>(
    "button[data-difficulty]",
  );
  const renderDifficulty = (difficulty: Difficulty) => {
    for (const button of difficultyButtons)
      button.setAttribute(
        "aria-pressed",
        String(button.dataset.difficulty === difficulty),
      );
  };
  const selectDifficulty = (difficulty: Difficulty) => {
    battle.setDifficulty(difficulty);
    renderDifficulty(view.state.difficulty);
  };
  for (const button of difficultyButtons)
    button.addEventListener("click", () => {
      const choice = button.dataset.difficulty;
      if (isDifficulty(choice)) selectDifficulty(choice);
    });
  renderDifficulty(view.state.difficulty);
  $("start").addEventListener("click", () => launch("skirmish"));
  $("start-survival").addEventListener("click", () => launch("survival"));
  $("start-naval").addEventListener("click", () => {
    menu.hidden = true;
    battle.start(NAVAL_BATTLEFIELD, "naval");
  });
  void battle.ready.then(() => {
    $<HTMLButtonElement>("start-tutorial").disabled = false;
  });
  $("start-tutorial").addEventListener("click", () => {
    menu.hidden = true;
    battle.startTutorial();
  });
  $("menu-settings").addEventListener("click", () =>
    openPausingDialog("settings-dialog"),
  );
  bindAlmanac(battle);
  $("pause-settings").addEventListener("click", () =>
    openPausingDialog("settings-dialog"),
  );
  const toMenu = () => returnToMenu(battle);
  $("pause-menu").addEventListener("click", toMenu);
  $("result-menu").addEventListener("click", toMenu);
  bindSavedGame(battle, toMenu);
}

/** Discards the current match and shows the title screen again. */
export function returnToMenu(battle: BattleScene): void {
  $("result-screen").hidden = true;
  battle.returnToMenu();
  const battlefield = $<HTMLSelectElement>("battlefield-choice");
  $("battlefield-seed-row").hidden = battlefield.value !== "random";
  for (const button of document.querySelectorAll<HTMLButtonElement>(
    "button[data-difficulty]",
  ))
    button.setAttribute(
      "aria-pressed",
      String(button.dataset.difficulty === view.state.difficulty),
    );
  $("start-screen").hidden = false;
  refreshContinue();
  $("start").focus();
}
