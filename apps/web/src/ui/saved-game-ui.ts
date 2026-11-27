import { BATTLEFIELDS } from "@bac/content";
import type { Difficulty, GameMode } from "@bac/shared";
import type { BattleScene } from "../game/BattleScene";
import { view } from "../game/session";
import {
  canSave,
  clearSave,
  loadSavedGame,
  peekSavedGame,
  saveGame,
} from "../saved-game";
import { $ } from "./dom";
import { formatMatchTime } from "./match-summary";
import { disarmRestart } from "./restart-confirmation";

/** Names the menu shows for a saved match's mode and difficulty (#572). */
const MODE_NAMES: Record<GameMode, string> = {
  skirmish: "Skirmish",
  survival: "Survival",
  naval: "Naval Warfare",
  laboratory: "Combat Laboratory",
};
const DIFFICULTY_NAMES: Record<Difficulty, string> = {
  normal: "Normal",
  hard: "Hard",
};

/** Shows or hides Continue on the main menu from what the slot holds. */
export function refreshContinue(): void {
  const saved = peekSavedGame();
  $("continue-note").textContent = "";
  $("continue-game").hidden = !saved;
  const banner = document.getElementById("continue-banner");
  if (banner) banner.hidden = !saved;
  if (!saved) return;
  const when = new Date(saved.savedAt).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
  const parts = [
    MODE_NAMES[saved.mode],
    saved.difficulty && DIFFICULTY_NAMES[saved.difficulty],
    BATTLEFIELDS[saved.battlefield].name,
    formatMatchTime(saved.tick),
    `saved ${when}`,
  ].filter(Boolean);
  $("continue-summary").textContent = ` ${parts.join(" · ")}`;
}

/**
 * The match is over, so its slot must not offer it again. Called while the
 * result is on screen; does nothing unless the match was continued from the
 * slot, so finishing an unrelated match leaves a different save alone.
 */
export function settleSavedGame(): void {
  if (!view.resumedFromSave) return;
  view.resumedFromSave = false;
  clearSave();
}

/** Save and leave in the pause banner, and Continue on the main menu. */
export function bindSavedGame(battle: BattleScene, toMenu: () => void): void {
  const continueButton = $<HTMLButtonElement>("continue-game");
  continueButton.disabled = true;
  void battle.ready.then(() => {
    continueButton.disabled = false;
  });
  continueButton.addEventListener("click", () => {
    const result = loadSavedGame();
    // A refused slot changes nothing: the title screen stays and the slot is
    // kept, so a fixed or restored browser profile can still use it.
    if (!result.ok) {
      $("continue-note").textContent = result.reason;
      return;
    }
    $("continue-note").textContent = "";
    $("start-screen").hidden = true;
    battle.loadSaved(result.state);
    disarmRestart();
  });
  $("pause-save").addEventListener("click", () => {
    if (!view.started || !canSave(view.state, view.practice)) return;
    // The previous slot stays until the new one is stored.
    if (saveGame(view.state)) {
      toMenu();
      return;
    }
    view.message =
      "Could not save: browser storage is full or unavailable, or this match cannot be restored. The match continues.";
  });
  refreshContinue();
}
